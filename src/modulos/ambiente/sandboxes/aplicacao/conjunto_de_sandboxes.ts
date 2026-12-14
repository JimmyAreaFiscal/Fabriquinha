/**
 * O conjunto compartilhado de sandboxes em container (CONCEITOS.md §7 e §13): aloca um container a cada ocupante
 * (exclusivo enquanto ele o usa) e o elimina quando ele acaba: nenhum container é reaproveitado, o próximo ocupante
 * recebe um novo. Na capacidade, o ocupante espera numa fila por ordem de chegada até um sandbox ser liberado
 * (MELHORIAS §8, regra 4).
 * O banco diz quem é de quem; o `GeradorDeAmbientes` é o único que cria e elimina os containers. A alocação devolvida é a
 * referência que a Execução usa para rodar comandos no container.
 */
import {
  identidadeDaInstalacaoDoHarness,
  type InstalacaoDoHarness,
} from "../../../../shared/infra/isolamento_do_ambiente.ts";
import type { DatabaseSync } from "node:sqlite";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { type Relogio, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import {
  type AmbienteGravado,
  buscarAmbienteAlocadoPara,
  eliminarAmbiente,
  inserirAmbienteAlocado,
  liberarAmbiente,
  listarAmbientes,
  reservarAmbienteParaEliminar,
} from "../armazenamento/ambientes.ts";
import type { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";
import type { Copias, GeradorDeAmbientes, Montagens, Recursos } from "../infra/gerador_de_ambientes.ts";
import { recolherParaOEspaco } from "../infra/pastas_do_ambiente.ts";

/** O que `#alocarSeHouverVaga` devolve quando o ocupante deve esperar na fila. */
const SEM_VAGA = Symbol("sem_vaga");

/** Um ocupante na fila de espera por vaga: com `sono`, dorme até uma liberação o acordar para refazer a alocação. */
interface EsperaPorVaga {
  dono: string;
  /** Houve liberação de vaga enquanto ele refazia a alocação: ao receber `SEM_VAGA`, refaz em vez de dormir. */
  liberadaNaRetentativa?: boolean;
  sono?: { acordar: () => void; rejeitar: (erro: Error) => void } | undefined;
}

type EsperaDormindo = EsperaPorVaga & { sono: NonNullable<EsperaPorVaga["sono"]> };

/** Tira o ocupante do sono e devolve como acordá-lo. */
function tirarDoSono(espera: EsperaDormindo): EsperaDormindo["sono"] {
  const { sono } = espera;
  (espera as EsperaPorVaga).sono = undefined;
  return sono;
}

const estaDormindo = (espera: EsperaPorVaga): espera is EsperaDormindo => espera.sono !== undefined;

/**
 * O que o conjunto precisa saber do serviço para montar o `AmbienteContainer`: a raiz da Fabriquinha, a porta da API do
 * agente, o home do usuário, de onde o container copia o `.claude` e o `.codex`, e o que o harness leva ao container: o
 * pacote dele (montado, com o `bin` à frente no PATH) e a pasta de configuração do harness do Auditor, que é copiada.
 */
export interface ServicoDoConjunto {
  raiz: string;
  porta_da_api: number;
  home_do_usuario: string;
  pacote_do_harness: string;
  /**
   * Perguntada na criação de cada container: o host sem o harness instalado roda no host_local.
   */
  instalacao_do_harness: () => InstalacaoDoHarness;
  dir_do_harness_do_auditor: string;
}

/**
 * Quem pede um sandbox, como o conjunto o vê: o identificador do ocupante (o `alocado_para` do banco) e a pasta que o
 * container monta em leitura e escrita.
 */
export interface OcupanteDoAmbiente {
  /**
   * O identificador opaco do ocupante: o conjunto só o compara, o grava em `alocado_para` e nomeia com ele a pasta para
   * onde recolhe as pastas de processo na liberação; quem pede escolhe o formato.
   */
  dono: string;
  /** A pasta das worktrees do projeto: o container serve a todos os trabalhos do ocupante no projeto, então monta a pasta do projeto, não a de um trabalho só. */
  pasta_das_worktrees_do_projeto: string;
}

/** O que o conjunto lê do Projeto: os arquivos de dependências do Ambiente, e o clone de onde saem e o `.env` que o container recebe. */
export interface ProjetoDoAmbiente {
  nome: string;
  raiz_git: string;
  /** A branch de onde a imagem lê os arquivos de dependências. */
  branch_base: string;
  arquivos_de_dependencias?: readonly string[];
}

/** Um container do conjunto como a lista o mostra: o gravado e, no Ambiente `container`, o uso medido agora pelo docker. */
export interface SituacaoDoAmbiente extends AmbienteGravado {
  /** Ausente no `host_local`, que nunca chama o docker, ou quando o docker não responde. */
  medido?: Recursos;
}

export class ConjuntoDeSandboxes {
  readonly #banco: DatabaseSync;
  readonly #gerador: GeradorDeAmbientes;
  /** A Configuração do Ambiente de quem monta, perguntada a cada uso: a mudança pela tela vale na pergunta seguinte. */
  readonly #configuracao: () => ConfiguracaoDoAmbiente;
  readonly #relogio: Relogio;
  readonly #servico: ServicoDoConjunto;
  /** Os containers que um `alocar` está criando e que o banco ainda não tem: ocupam vaga desde a decisão de criar. */
  #criacoesEmAndamento = 0;
  /** Os slots desses containers: o banco ainda não os tem, mas já não estão livres para outro `alocar`. */
  readonly #slotsEmCriacao = new Set<number>();
  /** Quem espera vaga, por ordem de chegada; fica na fila (acordado ou não) até receber o sandbox ou falhar. */
  readonly #filaDeEsperaPorVaga: EsperaPorVaga[] = [];
  /** O erro de `rejeitarEsperas`: depois dele ninguém mais espera, nem quem estava refazendo a alocação. */
  #erroDasEsperasEncerradas: Error | undefined;
  /** A última operação (`alocar` ou `limpar`) de cada dono, que nunca rejeita: a seguinte do mesmo dono roda depois dela. */
  readonly #ultimaOperacaoPorDono = new Map<string, Promise<void>>();

  constructor(
    banco: DatabaseSync,
    gerador: GeradorDeAmbientes,
    configuracao: () => ConfiguracaoDoAmbiente,
    servico: ServicoDoConjunto,
    relogio: Relogio = relogioDoSistema,
  ) {
    this.#banco = banco;
    this.#gerador = gerador;
    this.#configuracao = configuracao;
    this.#relogio = relogio;
    this.#servico = servico;
  }

  /** Os containers alocados agora, que recebem a credencial do host quando ela muda. */
  containersAlocados(): string[] {
    return listarAmbientes(this.#banco)
      .filter(({ estado }) => estado === "alocado")
      .map(({ container_id }) => container_id);
  }

  /** A alocação que o ocupante já tem, ou `undefined`. */
  alocacaoDe(ocupante: string): AmbienteGravado | undefined {
    return buscarAmbienteAlocadoPara(this.#banco, ocupante);
  }

  /**
   * O conjunto vivo, na ordem dos slots (o sem slot por último, do mais antigo ao mais novo), com o uso medido de cada
   * container numa chamada só ao docker, no Ambiente `container`; no `host_local` o docker nunca é chamado. O docker que
   * não responde só deixa o medido de fora.
   */
  async listar(): Promise<SituacaoDoAmbiente[]> {
    const gravados = listarAmbientes(this.#banco).sort(
      (a, b) => (a.slot ?? Number.POSITIVE_INFINITY) - (b.slot ?? Number.POSITIVE_INFINITY),
    );
    if (this.#configuracao().tipo === "host_local") return gravados;
    const medidos = await this.#gerador
      .medirUso(gravados.map(({ container_id }) => container_id))
      .catch(() => new Map<string, Recursos>());
    return gravados.map((gravado) => {
      const medido = medidos.get(gravado.container_id);
      return medido ? { ...gravado, medido } : gravado;
    });
  }

  /**
   * Dá ao ocupante um container novo; o que já tem um recebe o mesmo. Na capacidade, espera na fila: cada liberação de
   * vaga acorda o primeiro, que refaz a alocação, e quem chega com a fila não vazia entra atrás. `rejeitarEsperas`
   * encerra a espera com erro. O container que parou, ou que foi religado fora da Fabriquinha e perdeu as regras de
   * rede, nunca é entregue: é eliminado e o ocupante recebe outro.
   */
  alocar(ocupante: OcupanteDoAmbiente, projeto: Required<ProjetoDoAmbiente>): Promise<AmbienteGravado> {
    return this.#enfileirarNoDono(ocupante.dono, () => this.#alocarEsperandoVaga(ocupante, projeto));
  }

  /**
   * Roda `operacao` depois de a anterior do mesmo dono terminar, com sucesso ou erro: a falha de uma não passa para a
   * seguinte. Donos diferentes não se esperam.
   */
  async #enfileirarNoDono<T>(dono: string, operacao: () => Promise<T>): Promise<T> {
    const anterior = this.#ultimaOperacaoPorDono.get(dono) ?? Promise.resolve();
    const emExecucao = anterior.then(operacao);
    const terminada = emExecucao.then(
      () => undefined,
      () => undefined,
    );
    this.#ultimaOperacaoPorDono.set(dono, terminada);
    try {
      return await emExecucao;
    } finally {
      if (this.#ultimaOperacaoPorDono.get(dono) === terminada) this.#ultimaOperacaoPorDono.delete(dono);
    }
  }

  async #alocarEsperandoVaga(
    ocupante: OcupanteDoAmbiente,
    projeto: Required<ProjetoDoAmbiente>,
  ): Promise<AmbienteGravado> {
    let espera: EsperaPorVaga | undefined;
    try {
      for (;;) {
        const alocado = await this.#alocarSeHouverVaga(ocupante, projeto, espera !== undefined);
        if (alocado !== SEM_VAGA) return alocado;
        if (this.#erroDasEsperasEncerradas) throw this.#erroDasEsperasEncerradas;
        if (espera?.liberadaNaRetentativa) {
          espera.liberadaNaRetentativa = false;
          continue;
        }
        espera ??= this.#entrarNaFilaDeEspera(ocupante.dono);
        await this.#dormirAteAcordar(espera);
      }
    } finally {
      if (espera) this.#filaDeEsperaPorVaga.splice(this.#filaDeEsperaPorVaga.indexOf(espera), 1);
      this.#acordarEsperasDoDono(ocupante.dono);
      if (espera) this.#acordarOPrimeiroDaFila();
    }
  }

  /** Os ocupantes que esperam vaga, na ordem de chegada. */
  ocupantesNaFilaDeEspera(): readonly string[] {
    return this.#filaDeEsperaPorVaga.map(({ dono }) => dono);
  }

  /** Encerra a espera de todos os ocupantes da fila e de quem pedir vaga depois: o `alocar` de cada um lança `erro`. */
  rejeitarEsperas(erro: Error): void {
    this.#erroDasEsperasEncerradas = erro;
    for (const espera of this.#filaDeEsperaPorVaga.filter(estaDormindo)) {
      tirarDoSono(espera).rejeitar(erro);
    }
  }

  #entrarNaFilaDeEspera(dono: string): EsperaPorVaga {
    const espera: EsperaPorVaga = { dono };
    this.#filaDeEsperaPorVaga.push(espera);
    return espera;
  }

  #dormirAteAcordar(espera: EsperaPorVaga): Promise<void> {
    return new Promise<void>((acordar, rejeitar) => {
      espera.sono = { acordar, rejeitar };
    });
  }

  /**
   * Chamada a cada vaga liberada: só o primeiro da fila a recebe. Se dorme, acorda e refaz a alocação sem perder o lugar;
   * se já está refazendo, marca a liberação para ele refazer de novo em vez de dormir. Nunca acorda o segundo no lugar dele.
   */
  #acordarOPrimeiroDaFila(): void {
    const primeiro = this.#filaDeEsperaPorVaga[0];
    if (!primeiro) return;
    if (estaDormindo(primeiro)) tirarDoSono(primeiro).acordar();
    else primeiro.liberadaNaRetentativa = true;
  }

  #acordarEsperasDoDono(dono: string): void {
    for (const espera of this.#filaDeEsperaPorVaga.filter(estaDormindo)) {
      if (espera.dono === dono) tirarDoSono(espera).acordar();
    }
  }

  /** Uma tentativa de alocação; `SEM_VAGA` manda o ocupante esperar. `naFila`: já está na fila, então não cede o lugar. */
  async #alocarSeHouverVaga(
    { dono: alocadoPara, pasta_das_worktrees_do_projeto }: OcupanteDoAmbiente,
    projeto: Required<ProjetoDoAmbiente>,
    naFila: boolean,
  ): Promise<AmbienteGravado | typeof SEM_VAGA> {
    const servico = this.#servico;
    const imagem = await this.#gerador.garantirImagem(projeto);
    const instalacaoDoHarness = servico.instalacao_do_harness();
    const identidadeDaInstalacao = identidadeDaInstalacaoDoHarness(instalacaoDoHarness);
    const jaAlocado = buscarAmbienteAlocadoPara(this.#banco, alocadoPara);
    if (jaAlocado) {
      if (await this.#gerador.regrasDeRedeIntactas(jaAlocado)) return jaAlocado;
      await this.#eliminarPerdido(jaAlocado);
    }
    if (!naFila && this.#filaDeEsperaPorVaga.length > 0 && this.#configuracao().capacidade_do_conjunto !== null)
      return SEM_VAGA;
    const montagens: Montagens = {
      pastaDasWorktreesDoProjeto: pasta_das_worktrees_do_projeto,
      raiz_git: projeto.raiz_git,
      raiz: servico.raiz,
      pacote: servico.pacote_do_harness,
      harness: instalacaoDoHarness,
    };
    const copias: Copias = { dir_do_pi: servico.dir_do_harness_do_auditor, home_do_usuario: servico.home_do_usuario };
    if (!this.#reservarVagaNoConjunto()) return SEM_VAGA;
    let slot: number | undefined;
    let criou = false;
    try {
      const slotsTomadosNoDocker = await this.#gerador.listarSlotsTomadosNoDocker();
      slot = this.#reservarMenorSlotLivre(slotsTomadosNoDocker);
      const alocado = await this.#criarAlocado(
        imagem,
        alocadoPara,
        servico.porta_da_api,
        slot,
        montagens,
        copias,
        identidadeDaInstalacao,
      );
      criou = true;
      return alocado;
    } finally {
      this.#criacoesEmAndamento--;
      if (slot !== undefined) this.#slotsEmCriacao.delete(slot);
      if (!criou) this.#acordarOPrimeiroDaFila();
    }
  }

  /**
   * Reserva a vaga do container que o `alocar` vai criar, ainda no trecho síncrono: só conta a criação e devolve
   * `true`; na capacidade, devolve `false` e o ocupante espera.
   */
  #reservarVagaNoConjunto(): boolean {
    const capacidade = this.#configuracao().capacidade_do_conjunto;
    if (capacidade !== null && listarAmbientes(this.#banco).length + this.#criacoesEmAndamento >= capacidade)
      return false;
    this.#criacoesEmAndamento++;
    return true;
  }

  /**
   * Reserva, sem `await`, o menor número >= 1 que nenhum container vivo do banco, em criação ou com o nome tomado no
   * docker usa: o do eliminado volta a servir quando o `rm` o tira do docker. Contar o docker cobre o reservado para
   * eliminar cujo `rm` não acabou ou falhou e o container de outra instância no mesmo daemon, que nunca é removido.
   */
  #reservarMenorSlotLivre(slotsTomadosNoDocker: ReadonlySet<number>): number {
    const emUso = new Set<number | null>([
      ...listarAmbientes(this.#banco).map(({ slot }) => slot),
      ...this.#slotsEmCriacao,
      ...slotsTomadosNoDocker,
    ]);
    let slot = 1;
    while (emUso.has(slot)) slot++;
    this.#slotsEmCriacao.add(slot);
    return slot;
  }

  /** Libera o container `id` alocado: recolhe o que o ocupante pôs nele e o elimina; `sujo` se a eliminação falha. O que não está alocado fica como está. */
  async limpar(id: string): Promise<void> {
    const alocado = this.#buscarAlocado(id);
    if (!alocado) return;
    await this.#enfileirarNoDono(String(alocado.alocado_para), async () => {
      const aindaAlocado = this.#buscarAlocado(id);
      if (aindaAlocado) await this.#recolherEEliminar(aindaAlocado);
    });
  }

  #buscarAlocado(id: string): AmbienteGravado | undefined {
    return listarAmbientes(this.#banco).find((candidato) => candidato.id === id && candidato.estado === "alocado");
  }

  async #recolherEEliminar(ambiente: AmbienteGravado): Promise<void> {
    try {
      recolherParaOEspaco(this.#servico.raiz, ambiente.id, String(ambiente.alocado_para));
      await this.#gerador.eliminar(ambiente);
      eliminarAmbiente(this.#banco, ambiente.id);
    } catch {
      liberarAmbiente(this.#banco, ambiente.id, "sujo", this.#relogio.agora());
    }
    this.#acordarOPrimeiroDaFila();
  }

  /** Elimina um container do conjunto; só vale para o `livre` ou `sujo`, nunca para o que um ocupante está usando. */
  async eliminar(id: string): Promise<void> {
    const reservado = reservarAmbienteParaEliminar(this.#banco, id);
    if (reservado) return this.#eliminarContainerReservadoEAcordar(reservado);
    const ambiente = listarAmbientes(this.#banco).find((candidato) => candidato.id === id);
    if (!ambiente) throw new ErroDeRegra(`o ambiente ${id} não existe`, "confira o id do ambiente");
    throw new ErroDeRegra(`o ambiente ${id} está alocado a ${String(ambiente.alocado_para)}`, "espere o Espaço acabar");
  }

  /** Tenta eliminar de novo os containers que não estão alocados (`sujo`, que a liberação não conseguiu eliminar): o que falha continua `sujo` para o ciclo seguinte. */
  async eliminarParados(): Promise<void> {
    const parados = listarAmbientes(this.#banco).filter(({ estado }) => estado !== "alocado");
    await Promise.all(parados.map((parado) => this.#eliminarParado(parado)));
  }

  async #eliminarParado(parado: AmbienteGravado): Promise<void> {
    try {
      await this.#gerador.eliminar(parado);
      eliminarAmbiente(this.#banco, parado.id);
      this.#acordarOPrimeiroDaFila();
    } catch {
      return;
    }
  }

  /**
   * Confere o banco com o docker na subida: container com o rótulo desta instância que o banco não conhece é órfão e é
   * eliminado, o que libera o nome `<instância>-slot-<n>` que uma subida anterior deixou; os de outra instância e os
   * antigos, sem o rótulo `fabriquinha.instancia`, nunca são listados e ficam intactos. Linha do banco cujo container
   * sumiu (inclusive o antigo, que a listagem não vê) vira `eliminado`. O que parou está perdido (religado, ficaria sem
   * as regras de rede) e o sem slot (de antes do slot existir) também: as sessões e execuções do ocupante vão para o
   * Espaço e o container é eliminado. Todo container ainda `alocado` e rodando era de um ocupante da instância anterior,
   * cujo processo morreu com o reinício: é recolhido e eliminado (`sujo` se a eliminação falhar).
   * ponytail: um `alocar` que chegue durante esta espera pode ter o container recém-alocado limpo; a subida é curta e o
   * agendador só liga depois dela.
   */
  async reconciliarNaSubida(): Promise<void> {
    const noDocker = await this.#gerador.listarDaFabriquinha();
    const noBanco = listarAmbientes(this.#banco);
    const containersDoBanco = new Set(noBanco.map(({ container_id }) => container_id));
    const containersDoDocker = new Set(noDocker.map(({ container_id }) => container_id));
    const containersParados = new Set(
      noDocker.filter(({ rodando }) => !rodando).map(({ container_id }) => container_id),
    );
    for (const orfao of noDocker.filter(({ container_id }) => !containersDoBanco.has(container_id)))
      await this.#gerador.eliminar(orfao);
    for (const ambiente of noBanco) {
      if (!containersDoDocker.has(ambiente.container_id)) eliminarAmbiente(this.#banco, ambiente.id);
      else if (containersParados.has(ambiente.container_id) || ambiente.slot === null)
        await this.#eliminarPerdido(ambiente);
      else if (ambiente.estado === "alocado") await this.#recolherEEliminar(ambiente);
    }
  }

  /** O que o conjunto sabe do serviço: a raiz, a porta da API e o harness que o `AmbienteContainer` usa. */
  get servico(): ServicoDoConjunto {
    return this.#servico;
  }

  async #criarAlocado(
    imagem: string,
    alocadoPara: string,
    portaDaApi: number,
    slot: number,
    montagens: Montagens,
    copias: Copias,
    identidadeDaInstalacao: string,
  ): Promise<AmbienteGravado> {
    const criado = await this.#gerador.criar(imagem, this.#configuracao(), portaDaApi, slot, montagens, copias);
    const alocado: AmbienteGravado = {
      ...criado,
      imagem,
      estado: "alocado",
      alocado_para: alocadoPara,
      instalacao_do_harness: identidadeDaInstalacao,
      criado_em: this.#relogio.agora(),
      liberado_em: null,
    };
    try {
      inserirAmbienteAlocado(this.#banco, { ...alocado, alocado_para: alocadoPara });
    } catch (erro) {
      await this.#gerador.eliminar(criado);
      throw erro;
    }
    return alocado;
  }

  /** Elimina o container que parou ou perdeu as regras de rede, depois de recolher para o Espaço o que o ocupante pôs nele. */
  async #eliminarPerdido(perdido: AmbienteGravado): Promise<void> {
    if (perdido.estado === "alocado") recolherParaOEspaco(this.#servico.raiz, perdido.id, String(perdido.alocado_para));
    eliminarAmbiente(this.#banco, perdido.id);
    try {
      await this.#gerador.eliminar(perdido);
    } finally {
      this.#acordarOPrimeiroDaFila();
    }
  }

  /** Elimina o container reservado e, acabado o `rm`, acorda o primeiro da fila: a vaga que ele deixa é de quem espera. */
  async #eliminarContainerReservadoEAcordar(reservado: AmbienteGravado): Promise<void> {
    try {
      await this.#gerador.eliminar(reservado);
    } finally {
      this.#acordarOPrimeiroDaFila();
    }
  }
}

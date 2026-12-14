// A gestão dos Ambientes (CONCEITOS.md §7), a única entrada do domínio: quem monta entrega a Configuração do Ambiente, o
// banco do inventário e o que o serviço sabe de si; a montagem confere o conjunto com o docker na subida (e, sem o docker,
// de novo a cada minuto, até ele responder) e liga a eliminação dos sandboxes sujos e a manutenção das credenciais dos agentes (renovadas só no host e copiadas, enxutas, aos containers), que `parar` desliga. Quem pede um Ambiente recebe o do host local ou o container alocado do
// conjunto, que executa, lança e sinaliza nele. Ambiente não conhece demandas, tickets nem etapas: o ocupante é opaco.
import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { ErroDeConjuntoNaoConferido, ErroExterno } from "../../../../shared/nucleo/erros.ts";
import type { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";
import { type Relogio, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import {
  type AmbienteGravado,
  ConjuntoDeSandboxes,
  CredenciaisDosContainers,
  GeradorDeAmbientes,
  lerNomeDaInstancia,
  type OcupanteDoAmbiente,
  type ProjetoDoAmbiente,
  type ServicoDoConjunto,
  type SituacaoDoAmbiente,
} from "../../sandboxes/publico.ts";
import type { Ambiente } from "../infra/ambiente.ts";
import { AmbienteContainer } from "../infra/container/ambiente_container.ts";
import { AmbienteHostLocal } from "../infra/host_local/ambiente_host_local.ts";

/** De quanto em quanto tempo a gestão tenta eliminar de novo os containers sujos ou, antes da conferência, tenta conferir. */
const INTERVALO_DA_MANUTENCAO_DO_CONJUNTO_MS = 60_000;

/** O que quem monta a gestão entrega a ela. */
export interface MontagemDaGestaoDeAmbientes {
  /** O banco do inventário dos containers (tabela `ambiente`). */
  banco: DatabaseSync;
  /**
   * A Configuração do Ambiente de quem monta, perguntada a cada uso: a mudança pela tela vale na pergunta seguinte, sem
   * remontar (remontar conferiria o conjunto de novo e limparia os containers em uso).
   */
  configuracao: () => ConfiguracaoDoAmbiente;
  servico: ServicoDoConjunto;
  relogio?: Relogio;
  /** Para onde vão as falhas do trabalho de fundo (a conferência da subida e a eliminação dos sujos). */
  registrarErro: (erro: unknown) => void;
}

/** Os Ambientes onde o trabalho roda: o host local do serviço ou os containers do conjunto. */
export interface GestaoDeAmbientes {
  /**
   * O conjunto de containers da Fabriquinha, do mais antigo ao mais novo, com o uso medido de cada um numa chamada só ao
   * docker; o medido fica de fora no `host_local`, que nunca chama o docker, e quando o docker não responde.
   */
  listar(): Promise<SituacaoDoAmbiente[]>;
  /**
   * O Ambiente em que o ocupante passa a rodar. No `container`, o do conjunto: o que ele já tem, um livre da imagem do
   * projeto ou um novo; na capacidade e sem parado que ceda a vaga, espera na fila (por ordem de chegada) até um sandbox
   * ser liberado, ou até `parar`, que lança `ErroExterno`. No `host_local`, ou para o projeto sem arquivo de
   * dependências, o do serviço, sem espera.
   */
  alocar(ocupante: OcupanteDoAmbiente, projeto: ProjetoDoAmbiente): Promise<Ambiente>;
  /** Os ocupantes que esperam um sandbox livre, na ordem de chegada; vazia no `host_local` e sem capacidade no conjunto. */
  ocupantesNaFilaDeEspera(): readonly string[];
  /** O Ambiente já alocado ao `ocupante`; sem alocação, sem ocupante ou no `host_local`, o do serviço. */
  ambienteDo(ocupante?: string): Ambiente;
  /** Libera o container `id` alocado: recolhe o que o ocupante pôs nele e o elimina (`sujo`, se a eliminação falha); o do serviço e o não alocado ficam como estão. */
  limpar(id: string): Promise<void>;
  /** Elimina o container `id` livre ou sujo; o alocado e o desconhecido são recusados com `ErroDeRegra`. */
  deletar(id: string): Promise<void>;
  /** Se o `alocar` já pode usar o conjunto: o docker o conferiu; no `host_local`, sempre, porque nada é conferido lá. */
  conjuntoConferidoComODocker(): boolean;
  /** Encerra as esperas por sandbox (o `alocar` de cada uma lança `ErroExterno`), desliga a eliminação dos sujos e espera a que está em andamento. */
  parar(): Promise<void>;
}

/**
 * Monta a gestão. No `container`, antes de devolvê-la, confere o conjunto com o docker (elimina os órfãos e os que o
 * reinício deixou alocados e os que pararam). O docker que não responde não impede a subida: a falha vai a
 * `registrarErro`, nenhum sandbox é alocado e a manutenção do minuto seguinte tenta de novo. Depois da conferência, de minuto em
 * minuto, a gestão tenta eliminar de novo os sandboxes sujos enquanto o tipo for `container`.
 */
export async function montarGestaoDeAmbientes(montagem: MontagemDaGestaoDeAmbientes): Promise<GestaoDeAmbientes> {
  const gestao = new GestaoDoConjunto(montagem);
  if (montagem.configuracao().tipo === "container") await gestao.reconciliarNaSubida();
  gestao.ligarManutencaoPeriodicaDoConjunto();
  return gestao;
}

class GestaoDoConjunto implements GestaoDeAmbientes {
  readonly #sandboxes: ConjuntoDeSandboxes;
  /** As credenciais dos agentes que os containers recebem do host, que só o host renova. */
  readonly #credenciais: CredenciaisDosContainers;
  readonly #configuracao: () => ConfiguracaoDoAmbiente;
  readonly #registrarErro: (erro: unknown) => void;
  readonly #doServico = new AmbienteHostLocal();
  #relogioDaManutencaoDoConjunto: NodeJS.Timeout | undefined;
  /** A manutenção (conferência ou eliminação dos sujos) em andamento: no máximo uma, e o `parar` a espera. */
  #manutencaoDoConjuntoEmAndamento: Promise<void> | undefined;
  /** Se o conjunto já foi conferido com o docker; até lá, nenhum sandbox é alocado. */
  #conjuntoConferido = false;

  constructor({
    banco,
    configuracao,
    servico,
    relogio = relogioDoSistema,
    registrarErro,
  }: MontagemDaGestaoDeAmbientes) {
    const gerador = new GeradorDeAmbientes(lerNomeDaInstancia(banco));
    this.#sandboxes = new ConjuntoDeSandboxes(banco, gerador, configuracao, servico, relogio);
    this.#credenciais = new CredenciaisDosContainers(
      gerador,
      {
        copias: { dir_do_pi: servico.dir_do_harness_do_auditor, home_do_usuario: servico.home_do_usuario },
        instalacaoDoPi: servico.instalacao_do_harness,
      },
      relogio,
    );
    this.#configuracao = configuracao;
    this.#registrarErro = registrarErro;
  }

  get #ehContainer(): boolean {
    return this.#configuracao().tipo === "container";
  }

  listar(): Promise<SituacaoDoAmbiente[]> {
    return this.#sandboxes.listar();
  }

  async alocar(ocupante: OcupanteDoAmbiente, projeto: ProjetoDoAmbiente): Promise<Ambiente> {
    const { arquivos_de_dependencias } = projeto;
    if (!this.#ehContainer || !arquivos_de_dependencias?.length) return this.#doServico;
    if (!this.#conjuntoConferido)
      throw new ErroDeConjuntoNaoConferido(
        "o conjunto de sandboxes ainda não foi conferido com o docker",
        "o trabalho volta a tentar quando o Docker responder; confira se o Docker está rodando",
      );
    this.#credenciais.exigirCredenciaisValidas();
    const alocado = await this.#sandboxes.alocar(ocupante, { ...projeto, arquivos_de_dependencias });
    await this.#credenciais.levarAoContainer(alocado.container_id);
    const container = this.#comoAmbienteContainer(alocado);
    container.levarEnvDoProjeto(projeto.raiz_git);
    return container;
  }

  conjuntoConferidoComODocker(): boolean {
    return !this.#ehContainer || this.#conjuntoConferido;
  }

  ocupantesNaFilaDeEspera(): readonly string[] {
    return this.#sandboxes.ocupantesNaFilaDeEspera();
  }

  ambienteDo(ocupante?: string): Ambiente {
    const alocado = ocupante !== undefined && this.#ehContainer ? this.#sandboxes.alocacaoDe(ocupante) : undefined;
    return alocado ? this.#comoAmbienteContainer(alocado) : this.#doServico;
  }

  async limpar(id: string): Promise<void> {
    if (id !== this.#doServico.id) await this.#sandboxes.limpar(id);
  }

  deletar(id: string): Promise<void> {
    return this.#sandboxes.eliminar(id);
  }

  async parar(): Promise<void> {
    this.#sandboxes.rejeitarEsperas(
      new ErroExterno("o serviço está parando", "o trabalho volta a tentar quando o serviço subir"),
    );
    clearInterval(this.#relogioDaManutencaoDoConjunto);
    await this.#manutencaoDoConjuntoEmAndamento;
  }

  async reconciliarNaSubida(): Promise<void> {
    try {
      await this.#sandboxes.reconciliarNaSubida();
      this.#conjuntoConferido = true;
    } catch (erro) {
      this.#registrarErro(erro);
    }
  }

  ligarManutencaoPeriodicaDoConjunto(): void {
    this.#relogioDaManutencaoDoConjunto = setInterval(() => {
      this.#manterOConjunto().catch(this.#registrarErro);
    }, INTERVALO_DA_MANUTENCAO_DO_CONJUNTO_MS);
    this.#relogioDaManutencaoDoConjunto.unref();
  }

  async #manterOConjunto(): Promise<void> {
    if (!this.#ehContainer || this.#manutencaoDoConjuntoEmAndamento) return;
    const manutencao = this.#conjuntoConferido ? this.#eliminarSujosEManterCredenciais() : this.reconciliarNaSubida();
    this.#manutencaoDoConjuntoEmAndamento = manutencao.finally(() => {
      this.#manutencaoDoConjuntoEmAndamento = undefined;
    });
    await this.#manutencaoDoConjuntoEmAndamento;
  }

  #eliminarSujosEManterCredenciais(): Promise<void> {
    return this.#sandboxes
      .eliminarParados()
      .catch(this.#registrarErro)
      .then(() => this.#credenciais.manter(this.#sandboxes.containersAlocados(), this.#registrarErro));
  }

  #comoAmbienteContainer({ id, container_id }: Pick<AmbienteGravado, "id" | "container_id">): AmbienteContainer {
    const { raiz, porta_da_api, pacote_do_harness } = this.#sandboxes.servico;
    return new AmbienteContainer({
      id,
      container_id,
      bin_do_pacote: join(pacote_do_harness, "bin"),
      raiz,
      url_da_api: `http://host.docker.internal:${String(porta_da_api)}`,
      levarCredenciais: () => this.#credenciais.levarAoContainer(container_id),
    });
  }
}

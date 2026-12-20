/**
 * Cadastro do projeto (C19: registrar, editar e remover; F2 §4 e §6). `registrarProjeto` e `editarProjeto` só validam e
 * gravam; as conferências externas (F5 §2) e a da persona alocada são de `cadastrarProjetoDoFormulario` e
 * `editarProjetoDoFormulario`.
 */
import { readdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { caminhoArquivo, caminhoArquivoComprimido } from "../../../../shared/armazenamento/arquivos.ts";
import { escrever, raizDo } from "../../../../shared/armazenamento/banco.ts";
import { noLog } from "../../../../shared/infra/registro.ts";
import { ErroDeRegra, ErroExterno, mensagem } from "../../../../shared/nucleo/erros.ts";
import type { Hospedagem, RepositorioDoProjeto } from "../../../repositorio/publico.ts";
import { Projeto } from "../nucleo/projeto.ts";
import {
  anexosDeUsuariosSimulados,
  apagarCadastroDoProjeto,
  buscarProjeto,
  donoDoRepositorio,
  gravarProjeto,
  projetoExistente,
} from "../armazenamento/projetos.ts";
import {
  type AlocacaoDoFormulario,
  type AlocacoesDasEtapas,
  alocacoesDoCadastro,
  type ConferirPersonaExistente,
} from "./configuracao_do_agente.ts";

/** `<raiz>/simulacoes/<n>`: a pasta da execução simulada `n`, da Simulação que saiu (ticket 02); só a remoção a apaga. */
const pastaDaExecucaoSimulada = (raiz: string, execucao: number): string => join(raiz, "simulacoes", String(execucao));

/** O repositório só pode ser de um projeto. */
function recusarRepositorioDeOutroProjeto(banco: DatabaseSync, p: Projeto): void {
  const dono = donoDoRepositorio(banco, p.raiz_git, p.nome);
  if (dono !== undefined) {
    throw new ErroDeRegra(
      `o repositório ${p.raiz_git} já é do projeto ${dono}`,
      `edite o projeto ${dono} em vez de cadastrar outro para o mesmo repositório`,
    );
  }
}

/** C19: valida o schema do F1 (§3.3) e cadastra um projeto novo, com a preparação da worktree, numa transação. */
export function registrarProjeto(banco: DatabaseSync, entrada: unknown): Projeto {
  const p = Projeto.parse(entrada);
  escrever(banco, () => {
    recusarRepositorioDeOutroProjeto(banco, p);
    if (buscarProjeto(banco, p.nome) !== undefined)
      throw new ErroDeRegra(`já existe o projeto ${p.nome}`, "edite-o na Configuração");
    gravarProjeto(banco, p);
  });
  return p;
}

/**
 * C19: substitui o cadastro de um projeto que já existe, com as etapas e a preparação da worktree; o nome é a chave e não
 * muda. A chave do SonarQube e o resto das Verificações (da configuração SDLC) ficam como estão.
 */
/** @testes a produção edita pelo formulário (`editarProjetoDoFormulario`); os testes exercitam o caso de uso direto */
export function editarProjeto(banco: DatabaseSync, entrada: unknown): Projeto {
  const p = Projeto.parse(entrada);
  return escrever(banco, () => {
    recusarRepositorioDeOutroProjeto(banco, p);
    const { chave_sonarqube, verificacoes } = projetoExistente(banco, p.nome, "cadastre-o na Configuração");
    const editado = {
      ...p,
      chave_sonarqube,
      verificacoes: { ...verificacoes, preparacao: p.verificacoes.preparacao, instalacao: p.verificacoes.instalacao },
    };
    gravarProjeto(banco, editado);
    return editado;
  });
}

/**
 * Grava a configuração SDLC do projeto que existe (a chave do SonarQube e as Verificações, menos a preparação); as
 * alocação das personas, a preparação e os arquivos de dependências ficam como o cadastro os deixou.
 */
export function gravarConfiguracaoSdlc(banco: DatabaseSync, configurado: Projeto): Projeto {
  return escrever(banco, () => {
    const {
      harness,
      etapas,
      persona_auditor_automatico,
      effort_auditor_automatico,
      modelo_auditor_automatico,
      verificacoes,
      arquivos_de_dependencias,
    } = projetoExistente(banco, configurado.nome, "cadastre o projeto antes");
    const gravado = {
      ...configurado,
      harness,
      etapas,
      persona_auditor_automatico,
      ...(effort_auditor_automatico && { effort_auditor_automatico }),
      ...(modelo_auditor_automatico && { modelo_auditor_automatico }),
      ...(arquivos_de_dependencias && { arquivos_de_dependencias }),
      verificacoes: {
        ...configurado.verificacoes,
        preparacao: verificacoes.preparacao,
        instalacao: verificacoes.instalacao,
      },
    };
    gravarProjeto(banco, gravado);
    return gravado;
  });
}

/** O projeto como o formulário o manda: a hospedagem, que ele só mostra, é ignorada; o F5 a deduz do remoto. */
export type FormularioDoProjeto = Pick<Projeto, "nome" | "raiz_git" | "branch_base" | "arquivos_de_dependencias"> & {
  hospedagem?: Hospedagem;
  harness?: Projeto["harness"];
  preparacao: Projeto["verificacoes"]["preparacao"];
  instalacao: Projeto["verificacoes"]["instalacao"];
  configuracoes: AlocacoesDasEtapas;
  auditor_automatico?: AlocacaoDoFormulario | undefined;
};

/** O que confere o formulário: a persona de cada etapa e do Auditor automático, e o repositório, pelo Repositório. */
interface ConferenciasDoCadastro {
  conferirPersonaExistente: ConferirPersonaExistente;
  repositorio: Pick<RepositorioDoProjeto, "conferir" | "varrerBase">;
}

/**
 * C19 pelo formulário: confere o repositório (F5 §2; a falha é externa, ErroExterno, e nada é gravado) e as personas, e
 * grava o cadastro e a alocação numa transação só.
 */
async function conferirEGravar(
  banco: DatabaseSync,
  formulario: FormularioDoProjeto,
  gravar: typeof registrarProjeto,
  { conferirPersonaExistente, repositorio }: ConferenciasDoCadastro,
) {
  const { configuracoes, auditor_automatico, preparacao, instalacao, ...cadastro } = formulario;
  const { hospedagem } = await repositorio.conferir(cadastro).catch((error_: unknown) => {
    throw new ErroExterno(mensagem(error_));
  });
  const alocadas = alocacoesDoCadastro(configuracoes, auditor_automatico, conferirPersonaExistente);
  return gravar(banco, {
    ...cadastro,
    hospedagem,
    chave_sonarqube: formulario.nome,
    ...alocadas,
    verificacoes: { preparacao, instalacao },
  });
}

/**
 * O cadastro e só ele fixa o cursor inicial da base (F6 §4.4), pela varredura do Repositório; a edição não varre. A
 * varredura que falha só vai para o log: o agendador a refaz no dia seguinte.
 */
export async function cadastrarProjetoDoFormulario(
  banco: DatabaseSync,
  formulario: FormularioDoProjeto,
  conferencias: ConferenciasDoCadastro,
) {
  const salvo = await conferirEGravar(banco, formulario, registrarProjeto, conferencias);
  await conferencias.repositorio.varrerBase(salvo).catch(noLog);
  return salvo;
}

/** Edita o projeto que já existe com as mesmas conferências do cadastro, sem varrer a base. */
export const editarProjetoDoFormulario = (
  banco: DatabaseSync,
  formulario: FormularioDoProjeto,
  conferencias: ConferenciasDoCadastro,
) => conferirEGravar(banco, formulario, editarProjeto, conferencias);

/**
 * O que sobra para apagar no disco do que dependia do projeto: as execuções, as conversas das sessões, os anexos que
 * nenhuma evidência cita mais e as worktrees, que o Repositório remove depois do commit (cada falha vira um aviso).
 */
export interface SobrasNoDisco {
  execucoes: readonly string[];
  sessoes: readonly string[];
  anexosSemEvidencia: readonly string[];
  removerWorktrees: () => Promise<string[]>;
}

/**
 * O que depende do projeto e não é do cadastro dele: os pedidos, as dependências e o desenvolvimento deles nos outros
 * domínios. Quem remove o projeto apaga tudo isso na unidade de trabalho da remoção, recusando antes a execução em
 * andamento, e devolve o que sobra para apagar no disco.
 */
type ApagarOQueDependeDoProjeto = () => SobrasNoDisco;

/**
 * Remove o projeto e tudo o que depende dele, em qualquer estado (I-4): primeiro o banco, numa transação, com o que
 * `apagarOQueDependeDoProjeto` apaga antes do cadastro; depois,
 * com o banco já commitado, as pastas de execução, as sessões do pi, os anexos que nenhum outro projeto usa e as
 * worktrees do projeto.
 * Falha no disco vira aviso: o banco não volta atrás.
 * ponytail: janela de corrida. Uma submissão de outro projeto com o mesmo conteúdo copia o anexo fora da transação
 * (F2 §5.2); se ela cair entre a consulta dos órfãos e o `rm`, o arquivo some sob a evidência nova. É rara
 * (mesmo hash, no mesmo instante); se importar, trocar o `rm` por uma conferência no banco imediatamente antes.
 */
export async function removerProjeto(
  banco: DatabaseSync,
  nome: string,
  apagarOQueDependeDoProjeto: ApagarOQueDependeDoProjeto,
): Promise<{ projeto: Projeto; avisos: string[] }> {
  const { removido, execucoes, sessoes, simuladas, orfaos, removerWorktrees } = escrever(banco, () => {
    const removido = projetoExistente(banco, nome);
    const { execucoes, sessoes, anexosSemEvidencia, removerWorktrees } = apagarOQueDependeDoProjeto();
    const { simuladas } = apagarCadastroDoProjeto(banco, nome);
    const deUsuarioSimulado = anexosDeUsuariosSimulados(banco, anexosSemEvidencia);
    return {
      removido,
      execucoes,
      sessoes,
      simuladas,
      orfaos: anexosSemEvidencia.filter((sha256) => !deUsuarioSimulado.has(sha256)),
      removerWorktrees,
    };
  });

  const raiz = raizDo(banco);
  const avisos: string[] = [];
  const apagar = async (caminho: string) => {
    const deVerdade = await realpath(caminho).catch(() => caminho);
    for (const alvo of new Set([deVerdade, caminho])) {
      await rm(alvo, { recursive: true, force: true }).catch((error_: unknown) => {
        avisos.push(`não foi possível apagar ${alvo}: ${(error_ as Error).message}`);
      });
    }
  };

  const conversas = new Set(sessoes);
  const dirSessoes = join(raiz, "sessoes");
  const arquivosDeSessao = (await readdir(dirSessoes).catch(() => [])).filter((arquivo) =>
    conversas.has(arquivo.slice(arquivo.indexOf("_") + 1).replace(/\.jsonl(\.zst)?$/, "")),
  );
  await Promise.all([
    ...execucoes.map((id) => apagar(join(raiz, "execucoes", id.startsWith("E-") ? id : `E-${id}`))),
    ...simuladas.map((id) => apagar(pastaDaExecucaoSimulada(raiz, id))),
    ...arquivosDeSessao.map((arquivo) => apagar(join(dirSessoes, arquivo))),
    ...sessoes.map((conversa) => apagar(join(dirSessoes, conversa))),
    ...orfaos.flatMap((sha) => [apagar(caminhoArquivo(banco, sha)), apagar(caminhoArquivoComprimido(banco, sha))]),
  ]);
  avisos.push(...(await removerWorktrees()));
  return { projeto: removido, avisos };
}

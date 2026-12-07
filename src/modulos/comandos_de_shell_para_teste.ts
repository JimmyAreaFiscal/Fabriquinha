import { plataformaDoSistema, type Plataforma } from "../shared/infra/plataforma/plataforma.ts";

const NOME_DE_VARIAVEL_DE_AMBIENTE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function shellDaPlataformaEhPosix(plataforma: Plataforma): boolean {
  return !/pwsh|powershell/i.test(plataforma.comandoDoShell("").programa);
}

function textoEntreAspasSimples(texto: string, plataforma: Plataforma): string {
  if (shellDaPlataformaEhPosix(plataforma)) return `'${texto.replaceAll("'", `'\\''`)}'`;
  return `'${texto.replaceAll("'", "''")}'`;
}

/** Comando de shell, na sintaxe da plataforma, que dorme `segundos` e sai com código 0. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueDormeSegundos(segundos: number, plataforma = plataformaDoSistema()): string {
  return shellDaPlataformaEhPosix(plataforma)
    ? `sleep ${String(segundos)}`
    : `Start-Sleep -Seconds ${String(segundos)}`;
}

/** Comando de shell que escreve `texto` seguido de quebra de linha na saída padrão. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueEscreveTextoNaSaida(texto: string, plataforma = plataformaDoSistema()): string {
  const textoEscapado = textoEntreAspasSimples(texto, plataforma);
  return shellDaPlataformaEhPosix(plataforma) ? `printf '%s\\n' ${textoEscapado}` : `Write-Output ${textoEscapado}`;
}

/** Comando de shell que sai com o `codigo` informado, sem escrever nada. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueSaiComCodigo(codigo: number): string {
  return `exit ${String(codigo)}`;
}

/** Comando de shell que escreve `conteudo`, sem quebra de linha final, em `caminho`. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueEscreveArquivo(
  caminho: string,
  conteudo: string,
  plataforma = plataformaDoSistema(),
): string {
  const caminhoEscapado = textoEntreAspasSimples(caminho, plataforma);
  const conteudoEscapado = textoEntreAspasSimples(conteudo, plataforma);
  return shellDaPlataformaEhPosix(plataforma)
    ? `printf '%s' ${conteudoEscapado} > ${caminhoEscapado}`
    : `Set-Content -LiteralPath ${caminhoEscapado} -Value ${conteudoEscapado} -NoNewline`;
}

/** Comando de shell que escreve o conteúdo de `caminho` na saída padrão. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueLeArquivo(caminho: string, plataforma = plataformaDoSistema()): string {
  const caminhoEscapado = textoEntreAspasSimples(caminho, plataforma);
  return shellDaPlataformaEhPosix(plataforma)
    ? `cat ${caminhoEscapado}`
    : `Get-Content -LiteralPath ${caminhoEscapado}`;
}

/** Comando de shell que escreve "falhou" no stderr e sai com código 1. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueFalha(plataforma = plataformaDoSistema()): string {
  return shellDaPlataformaEhPosix(plataforma)
    ? "echo falhou >&2; exit 1"
    : "[Console]::Error.WriteLine('falhou'); exit 1";
}

/** Comando de shell que escreve o valor da variável de ambiente `nome` seguido de quebra de linha. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueImprimeVariavelDeAmbiente(nome: string, plataforma = plataformaDoSistema()): string {
  if (!NOME_DE_VARIAVEL_DE_AMBIENTE.test(nome)) throw new Error(`nome de variável de ambiente inválido: ${nome}`);
  return shellDaPlataformaEhPosix(plataforma) ? `printf '%s\\n' "$${nome}"` : `Write-Output $env:${nome}`;
}

/** Comando de shell que escreve o diretório atual seguido de quebra de linha. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueEscreveDiretorioAtual(plataforma = plataformaDoSistema()): string {
  return shellDaPlataformaEhPosix(plataforma) ? "pwd" : "(Get-Location).Path";
}

/** Comando de shell que roda o script `caminhoDoScript` com o mesmo node dos testes. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueExecutaScriptEmNode(caminhoDoScript: string, plataforma = plataformaDoSistema()): string {
  const comando = `${textoEntreAspasSimples(process.execPath, plataforma)} ${textoEntreAspasSimples(caminhoDoScript, plataforma)}`;
  return shellDaPlataformaEhPosix(plataforma) ? comando : `& ${comando}`;
}

/** Comando de shell que acrescenta `conteudo`, sem quebra de linha, ao fim de `caminho`. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueAcrescentaAoArquivo(
  caminho: string,
  conteudo: string,
  plataforma = plataformaDoSistema(),
): string {
  const caminhoEscapado = textoEntreAspasSimples(caminho, plataforma);
  const conteudoEscapado = textoEntreAspasSimples(conteudo, plataforma);
  return shellDaPlataformaEhPosix(plataforma)
    ? `printf '%s' ${conteudoEscapado} >> ${caminhoEscapado}`
    : `Add-Content -LiteralPath ${caminhoEscapado} -Value ${conteudoEscapado} -NoNewline`;
}

/** Comando de shell que cria a pasta `caminho` e as que faltarem até ela. @testes auxiliar dos testes de src/modulos/ */
export function comandoQueCriaPasta(caminho: string, plataforma = plataformaDoSistema()): string {
  const caminhoEscapado = textoEntreAspasSimples(caminho, plataforma);
  return shellDaPlataformaEhPosix(plataforma)
    ? `mkdir -p ${caminhoEscapado}`
    : `New-Item -ItemType Directory -Force -Path ${caminhoEscapado} | Out-Null`;
}

import { AmbienteHostLocal } from "../../src/modulos/ambiente/execucao/infra/host_local/ambiente_host_local.ts";
import { plataformaDoSistema } from "../../src/shared/infra/plataforma/plataforma.ts";

/**
 * O host local com a regra de PID do Windows (o PID não sinaliza depois da saída): registra todo PID que a Plataforma
 * encerraria e o encerra de verdade pela Plataforma do sistema onde o teste roda.
 */
export function hostLocalComPidDoWindows() {
  const plataformaDoSistemaDoTeste = plataformaDoSistema();
  const pidsEncerrados: number[] = [];
  const ambiente = new AmbienteHostLocal({
    ...plataformaDoSistemaDoTeste,
    identificadorSinalizavelDepoisDeSair: false,
    encerrarArvoreDeProcessos(pid, sinal) {
      pidsEncerrados.push(pid);
      plataformaDoSistemaDoTeste.encerrarArvoreDeProcessos(pid, sinal);
    },
  });
  return { ambiente, pidsEncerrados };
}

// Serviço de Verificação Automática de Atualizações e Conectividade
export const VERSAO_ATUAL_APP = '1.0.1';

export interface InfoAtualizacao {
  temAtualizacao: boolean;
  versaoNova?: string;
  nomeRelease?: string;
  notasVersao?: string;
  downloadUrl?: string;
  dataPublicacao?: string;
}

// Compara duas versões simples semver (ex: "1.0.1" > "1.0.0")
export function ehVersaoMaisRecente(versaoRemota: string, versaoLocal: string): boolean {
  const limpaRemota = versaoRemota.replace(/^v/i, '').trim();
  const limpaLocal = versaoLocal.replace(/^v/i, '').trim();

  const partesRemota = limpaRemota.split('.').map(n => parseInt(n, 10) || 0);
  const partesLocal = limpaLocal.split('.').map(n => parseInt(n, 10) || 0);

  for (let i = 0; i < Math.max(partesRemota.length, partesLocal.length); i++) {
    const r = partesRemota[i] || 0;
    const l = partesLocal[i] || 0;
    if (r > l) return true;
    if (r < l) return false;
  }

  return false;
}

// Verificação automática desativada a pedido do usuário para não interferir na interface
export async function verificarAtualizacaoDisponivel(): Promise<InfoAtualizacao> {
  return { temAtualizacao: false };
}

// Monitora quando a internet volta ou quando o usuário abre o app novamente
export function registrarListenersConexao(
  onVoltouOnline: () => void,
  onFicouOffline?: () => void
): () => void {
  const handleOnline = () => {
    console.log('Conexão restabelecida. Atualizando dados automaticamente...');
    onVoltouOnline();
  };

  const handleOffline = () => {
    console.log('Dispositivo ficou offline.');
    if (onFicouOffline) onFicouOffline();
  };

  const handleVisibilidade = () => {
    if (!document.hidden && navigator.onLine) {
      // Quando o usuário volta ao aplicativo após alternar de tela
      onVoltouOnline();
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibilidade);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    document.removeEventListener('visibilitychange', handleVisibilidade);
  };
}

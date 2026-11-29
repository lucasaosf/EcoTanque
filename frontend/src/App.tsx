import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { Posto, CombustivelTipo, OrdemBusca } from './types';
import { obterEstiloBandeira } from './types';
import { 
  obterPostosCadastrados, 
  salvarPostos, 
  filtrarEOrdenarPostos, 
  buscarPostosReaisOSM,
  obterUltimaPosicaoSalva,
  salvarUltimaPosicao
} from './services/postoService';
import { 
  solicitarPermissaoGPS, 
  obterPosicaoAtualDispositivo, 
  obterNomeLocalidade, 
  iniciarWatcherGPS, 
  pararWatcherGPS 
} from './services/gpsService';
import { calcularRotaVeicular, type RotaDetalhada } from './services/routingService';
import { 
  verificarAtualizacaoDisponivel, 
  registrarListenersConexao, 
  type InfoAtualizacao 
} from './services/updateService';
import { Header } from './components/Header';
import { Filtros } from './components/Filtros';
import { Mapa } from './components/Mapa';
import { ListaPostos } from './components/ListaPostos';
import { PainelNavegacao } from './components/PainelNavegacao';
import { CalculadoraFlex } from './components/CalculadoraFlex';
import { ModalAtualizarPreco } from './components/ModalAtualizarPreco';
import { ModalAtualizacaoDisponivel } from './components/ModalAtualizacaoDisponivel';
import { ModalPlanoPro } from './components/ModalPlanoPro';
import { BannerAnuncio } from './components/BannerAnuncio';
import { obterStatusAssinatura, type InfoAssinatura } from './services/subscriptionService';
import { MapPin, Sparkles, AlertCircle, Navigation, WifiOff, List, Map as MapIcon } from 'lucide-react';

const CIDADES_TESTE = [
  { nome: 'São Paulo (SP)', lat: -23.5682, lng: -46.6534 },
  { nome: 'Rio de Janeiro (RJ)', lat: -22.9436, lng: -43.1812 },
  { nome: 'Curitiba (PR)', lat: -25.4439, lng: -49.2891 },
  { nome: 'Belo Horizonte (MG)', lat: -19.9388, lng: -43.9332 },
  { nome: 'Brasília (DF)', lat: -15.8234, lng: -47.9255 },
  { nome: 'Salvador (BA)', lat: -12.9815, lng: -38.4552 },
  { nome: 'Porto Alegre (RS)', lat: -30.0245, lng: -51.2023 },
  { nome: 'Goiânia (GO)', lat: -16.7118, lng: -49.2711 },
];

export const App: React.FC = () => {
  // Posição inicial: recupera última posição salva offline ou padrão
  const posicaoCache = useMemo(() => obterUltimaPosicaoSalva(), []);
  const [lat, setLat] = useState<number>(posicaoCache?.lat ?? -23.5682);
  const [lng, setLng] = useState<number>(posicaoCache?.lng ?? -46.6534);
  const [cidadeNome, setCidadeNome] = useState<string>(posicaoCache?.cidadeNome ?? 'São Paulo (SP)');
  const [gpsReal, setGpsReal] = useState<{ lat: number; lng: number } | null>(null);
  const [carregandoGPS, setCarregandoGPS] = useState<boolean>(false);
  const [mensagemGPS, setMensagemGPS] = useState<string | null>(null);
  const [rastreandoAoVivo, setRastreandoAoVivo] = useState<boolean>(false);

  // Status de Conectividade e Auto-Sincronização
  const [estaOnline, setEstaOnline] = useState<boolean>(navigator.onLine);
  const [sincronizandoDados, setSincronizandoDados] = useState<boolean>(false);
  const [infoAtualizacao, setInfoAtualizacao] = useState<InfoAtualizacao | null>(null);

  // Filtros
  const [combustivel, setCombustivel] = useState<CombustivelTipo>('gasolina_comum');
  const [raioKm, setRaioKm] = useState<number>(5);
  const [ordem, setOrdem] = useState<OrdemBusca>('preco');
  const [visualizacao, setVisualizacao] = useState<'mapa' | 'lista'>('mapa');

  // Dados dos Postos
  const [postos, setPostos] = useState<Posto[]>(obterPostosCadastrados());
  const [postoParaEditar, setPostoParaEditar] = useState<Posto | null>(null);

  // Rota e Posto Selecionado
  const [postoDestino, setPostoDestino] = useState<Posto | null>(null);
  const [rotaAtiva, setRotaAtiva] = useState<RotaDetalhada | null>(null);

  // Modais
  const [modalCalculadoraAberto, setModalCalculadoraAberto] = useState<boolean>(false);
  const [modalAtualizarAberto, setModalAtualizarAberto] = useState<boolean>(false);
  const [modalProAberto, setModalProAberto] = useState<boolean>(false);

  // Status de Assinatura PRO (Controle de Anúncios e Recursos Exclusivos)
  const [assinatura, setAssinatura] = useState<InfoAssinatura>(obterStatusAssinatura());

  const watchIdRef = useRef<string | number | null>(null);

  // Selecionar posto e traçar rota viária com tempo estimado (ETA)
  const tracarRota = useCallback(async (posto: Posto, userLat: number, userLng: number) => {
    setPostoDestino(posto);
    setVisualizacao('mapa');
    const rota = await calcularRotaVeicular(userLat, userLng, posto.lat, posto.lng);
    setRotaAtiva(rota);
  }, []);

  // Obter localização via GPS do dispositivo (Nativo Android / Web)
  const obterLocalizacaoGPS = useCallback(async () => {
    setCarregandoGPS(true);
    setMensagemGPS(null);

    // 1. Dispara o pop-up nativo de permissão do celular
    await solicitarPermissaoGPS();

    // 2. Obtém as coordenadas reais do dispositivo
    const coords = await obterPosicaoAtualDispositivo();

    if (coords) {
      setLat(coords.lat);
      setLng(coords.lng);
      setGpsReal({ lat: coords.lat, lng: coords.lng });
      setRastreandoAoVivo(true);
      setCarregandoGPS(false);

      // Busca postos físicos reais com coordenadas exatas via OpenStreetMap
      buscarPostosReaisOSM(coords.lat, coords.lng, raioKm).then((postosReais) => {
        if (postosReais.length > 0) {
          setPostos((anteriores) => {
            const idsReais = new Set(postosReais.map((p) => p.id));
            const combinados = [...postosReais, ...anteriores.filter((a) => !idsReais.has(a.id))];
            salvarPostos(combinados);
            return combinados;
          });
        }
      });

      // Busca o nome da localidade em segundo plano com suporte a cache offline
      obterNomeLocalidade(coords.lat, coords.lng).then((nome) => {
        const nomeFinal = (nome && nome !== 'Sua Localização GPS') 
          ? nome 
          : (posicaoCache?.cidadeNome || 'Sua Região (Offline)');
        setCidadeNome(nomeFinal);
        salvarUltimaPosicao(coords.lat, coords.lng, nomeFinal);
      });
    } else {
      setCarregandoGPS(false);
      setMensagemGPS('Permissão de GPS necessária para encontrar os postos mais próximos. Toque em "Permitir GPS" ou escolha uma cidade.');
    }
  }, []);

  // 1. Ao abrir o app: Solicita a permissão do GPS do celular e centraliza na localização do dispositivo
  useEffect(() => {
    let montado = true;

    const iniciarComGPSDoDispositivo = async () => {
      setCarregandoGPS(true);
      setMensagemGPS(null);

      // Dispara o pop-up nativo de permissão do Android
      await solicitarPermissaoGPS();

      const coords = await obterPosicaoAtualDispositivo();
      if (!montado) return;

      if (coords) {
        setLat(coords.lat);
        setLng(coords.lng);
        setGpsReal({ lat: coords.lat, lng: coords.lng });
        setRastreandoAoVivo(true);
        setCarregandoGPS(false);

        // Busca postos físicos reais com coordenadas exatas via OpenStreetMap
        buscarPostosReaisOSM(coords.lat, coords.lng, raioKm).then((postosReais) => {
          if (!montado || postosReais.length === 0) return;
          setPostos((anteriores) => {
            const idsReais = new Set(postosReais.map((p) => p.id));
            const combinados = [...postosReais, ...anteriores.filter((a) => !idsReais.has(a.id))];
            salvarPostos(combinados);
            return combinados;
          });
        });

        obterNomeLocalidade(coords.lat, coords.lng).then((nome) => {
          if (!montado) return;
          const nomeFinal = (nome && nome !== 'Sua Localização GPS') 
            ? nome 
            : (posicaoCache?.cidadeNome || 'Sua Região (Offline)');
          setCidadeNome(nomeFinal);
          salvarUltimaPosicao(coords.lat, coords.lng, nomeFinal);
        });
      } else {
        setCarregandoGPS(false);
        setMensagemGPS('Permissão de GPS necessária para encontrar os postos perto de você. Toque em "Permitir GPS" ou escolha uma cidade.');
      }
    };

    iniciarComGPSDoDispositivo();

    return () => {
      montado = false;
    };
  }, []);

  // Busca postos em uma área remota ou navegada no mapa (para conferir com antecedência sem estar lá)
  const handleBuscarNestaArea = useCallback(async (novaLat: number, novaLng: number, nomeLocalidade?: string) => {
    setLat(novaLat);
    setLng(novaLng);
    setRastreandoAoVivo(false); // Pausa para o GPS físico não sobrescrever a exploração antecipada
    setSincronizandoDados(true);
    setPostoDestino(null);
    setRotaAtiva(null);

    if (nomeLocalidade) {
      setCidadeNome(nomeLocalidade);
      salvarUltimaPosicao(novaLat, novaLng, nomeLocalidade);
    } else {
      obterNomeLocalidade(novaLat, novaLng).then((nome) => {
        const final = (nome && nome !== 'Sua Localização GPS') ? nome : 'Área Selecionada';
        setCidadeNome(final);
        salvarUltimaPosicao(novaLat, novaLng, final);
      });
    }

    try {
      const postosReais = await buscarPostosReaisOSM(novaLat, novaLng, raioKm);
      if (postosReais.length > 0) {
        setPostos((anteriores) => {
          const idsReais = new Set(postosReais.map((p) => p.id));
          const combinados = [...postosReais, ...anteriores.filter((a) => !idsReais.has(a.id))];
          salvarPostos(combinados);
          return combinados;
        });
      }
    } catch (e) {
      console.warn('Erro ao carregar postos da área selecionada:', e);
    } finally {
      setSincronizandoDados(false);
    }
  }, [raioKm]);

  // Sincronização Automática dos Dados e Preços
  const sincronizarDadosAutomaticamente = useCallback(async (forcarGPS = false) => {
    if (!navigator.onLine) {
      setEstaOnline(false);
      return;
    }

    setEstaOnline(true);
    setSincronizandoDados(true);

    // 1. Verifica se há nova versão do APK disponível no GitHub
    try {
      const update = await verificarAtualizacaoDisponivel();
      if (update.temAtualizacao) {
        setInfoAtualizacao(update);
      }
    } catch (e) {
      console.warn('Erro ao checar atualizacao de versao', e);
    }

    // 2. Se forçado ou estiver no GPS, atualiza posição
    if (forcarGPS || rastreandoAoVivo) {
      const coords = await obterPosicaoAtualDispositivo();
      if (coords) {
        setLat(coords.lat);
        setLng(coords.lng);

        const postosLocais = await buscarPostosReaisOSM(coords.lat, coords.lng, raioKm);
        if (postosLocais.length > 0) {
          setPostos((anteriores) => {
            const combinados = [...postosLocais, ...anteriores.filter(a => !postosLocais.some(b => b.id === a.id))];
            salvarPostos(combinados);
            return combinados;
          });
        }
      }
    }

    setSincronizandoDados(false);
  }, [rastreandoAoVivo, raioKm]);

  // Listener para quando o app volta a ter internet ou quando o usuário abre o app novamente
  useEffect(() => {
    sincronizarDadosAutomaticamente(false);

    const desinscrever = registrarListenersConexao(
      () => {
        setEstaOnline(true);
        sincronizarDadosAutomaticamente(false);
      },
      () => {
        setEstaOnline(false);
      }
    );

    return () => desinscrever();
  }, [sincronizarDadosAutomaticamente]);

  // Rastreamento Contínuo com o Watcher Nativo do GPS quando ativado
  useEffect(() => {
    if (!rastreandoAoVivo) {
      if (watchIdRef.current !== null) {
        pararWatcherGPS(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    let ativo = true;

    iniciarWatcherGPS((coords) => {
      if (!ativo) return;
      setLat(coords.lat);
      setLng(coords.lng);

      if (postoDestino) {
        tracarRota(postoDestino, coords.lat, coords.lng);
      }
    }).then((id) => {
      if (ativo) {
        watchIdRef.current = id;
      } else if (id) {
        pararWatcherGPS(id);
      }
    });

    return () => {
      ativo = false;
      if (watchIdRef.current !== null) {
        pararWatcherGPS(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [rastreandoAoVivo, postoDestino, tracarRota]);

  // Garante busca automática de postos reais com coordenadas exatas ao navegar pelo mapa ou mudar raio
  useEffect(() => {
    let cancelado = false;
    const timer = setTimeout(async () => {
      try {
        const postosReais = await buscarPostosReaisOSM(lat, lng, raioKm);
        if (cancelado || postosReais.length === 0) return;
        setPostos((prev) => {
          const idsReais = new Set(postosReais.map((p) => p.id));
          const combinados = [...postosReais, ...prev.filter((p) => !idsReais.has(p.id))];
          salvarPostos(combinados);
          return combinados;
        });
      } catch (e) {
        console.warn('Erro ao atualizar postos reais da coordenada', e);
      }
    }, 450);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [lat, lng, raioKm]);

  // Postos filtrados e ordenados
  const postosProcessados = useMemo(() => {
    return filtrarEOrdenarPostos(postos, {
      lat,
      lng,
      raioKm,
      combustivel,
      ordem,
    });
  }, [postos, lat, lng, raioKm, combustivel, ordem]);

  // Estatísticas de menor preço e média
  const { menorPreco, precoMedio } = useMemo(() => {
    const precos = postosProcessados
      .map((p) => p.precos[combustivel])
      .filter((p): p is number => p !== null && p !== undefined);

    if (precos.length === 0) return { menorPreco: null, precoMedio: null };

    const menor = Math.min(...precos);
    const media = precos.reduce((a, b) => a + b, 0) / precos.length;
    return { menorPreco: menor, precoMedio: media };
  }, [postosProcessados, combustivel]);

  // Salvar novo preço
  const handleSalvarPreco = (
    postoId: string,
    combustivelTipo: CombustivelTipo,
    novoPreco: number,
    fonte: Posto['fonte']
  ) => {
    setPostos((anteriores) => {
      const atualizados = anteriores.map((p) => {
        if (p.id === postoId) {
          return {
            ...p,
            precos: {
              ...p.precos,
              [combustivelTipo]: novoPreco,
            },
            ultimaAtualizacao: 'agora mesmo',
            fonte: fonte,
            confiabilidade: fonte === 'NFC-e (SEFAZ)' ? 100 : Math.min(p.confiabilidade + 5, 100),
            confirmacoes: p.confirmacoes + 1,
          };
        }
        return p;
      });
      salvarPostos(atualizados);
      return atualizados;
    });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      {/* Alerta de GPS */}
      {mensagemGPS && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-xs text-amber-300 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{mensagemGPS}</span>
          </div>
          <button onClick={() => setMensagemGPS(null)} className="font-bold underline text-[11px]">
            Fechar
          </button>
        </div>
      )}

      {/* Header Principal com Status de Rede e Auto-Sync */}
      <Header
        cidadeAtual={cidadeNome}
        carregando={carregandoGPS}
        online={estaOnline}
        sincronizando={sincronizandoDados}
        onAtualizarLocalizacao={obterLocalizacaoGPS}
        visualizacao={visualizacao}
        setVisualizacao={setVisualizacao}
        abrirCalculadora={() => setModalCalculadoraAberto(true)}
        abrirModalAtualizar={() => {
          setPostoParaEditar(null);
          setModalAtualizarAberto(true);
        }}
        isPro={assinatura.isPro}
        abrirModalPro={() => setModalProAberto(true)}
      />

      {/* Seletor Rápido de Cidades Brasileiras e GPS */}
      <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-2 overflow-x-auto no-scrollbar flex items-center gap-2 text-xs">
        {/* Botão de Retornar / Travar no GPS do Celular */}
        <button
          onClick={obterLocalizacaoGPS}
          className={`px-3 py-1 rounded-md text-[11px] whitespace-nowrap transition-all flex items-center gap-1.5 font-bold shrink-0 ${
            rastreandoAoVivo
              ? 'bg-emerald-500 text-slate-950 shadow-md ring-2 ring-emerald-400/50'
              : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/50 hover:bg-emerald-900/60'
          }`}
        >
          <Navigation className={`w-3 h-3 text-emerald-400 ${carregandoGPS ? 'animate-spin' : ''}`} />
          <span>📍 Meu GPS Ao Vivo</span>
        </button>

        <span className="text-[11px] text-slate-500 font-semibold flex items-center gap-1 shrink-0 ml-1">
          <MapPin className="w-3 h-3 text-slate-400" />
          Testar:
        </span>
        {CIDADES_TESTE.map((c) => {
          const ativo = cidadeNome === c.nome && !rastreandoAoVivo;
          return (
            <button
              key={c.nome}
              onClick={() => {
                setLat(c.lat);
                setLng(c.lng);
                setCidadeNome(c.nome);
                salvarUltimaPosicao(c.lat, c.lng, c.nome);
                setRastreandoAoVivo(false);
                setPostoDestino(null);
                setRotaAtiva(null);
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] whitespace-nowrap transition-all shrink-0 ${
                ativo
                  ? 'bg-emerald-500 text-slate-950 font-bold shadow-md'
                  : 'bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              {c.nome}
            </button>
          );
        })}
      </div>

      {/* Banner Informativo / Solicitação de Permissão de GPS */}
      {mensagemGPS && (
        <div className="bg-amber-950/90 border-b border-amber-500/50 px-4 py-2 flex items-center justify-between text-xs text-amber-200 shadow-md">
          <span className="flex items-center gap-2 truncate">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">{mensagemGPS}</span>
          </span>
          <button
            onClick={obterLocalizacaoGPS}
            className="px-3 py-1 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-black rounded text-[11px] shrink-0 ml-2 shadow transition-all"
          >
            Permitir GPS
          </button>
        </div>
      )}

      {/* Banner de Modo Offline Inteligente */}
      {!estaOnline && (
        <div className="bg-gradient-to-r from-amber-950/95 via-slate-900/95 to-amber-950/95 border-b border-amber-500/40 px-4 py-2 flex items-center justify-between text-xs text-amber-200 shadow-md">
          <div className="flex items-center gap-2 min-w-0 pr-2">
            <WifiOff className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
            <div className="truncate text-[11px] sm:text-xs">
              <strong className="text-amber-300">Modo Offline Ativo:</strong> GPS do aparelho e postos salvos disponíveis sem internet!
            </div>
          </div>
          {visualizacao === 'mapa' ? (
            <button
              onClick={() => setVisualizacao('lista')}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-black rounded text-[11px] shrink-0 shadow flex items-center gap-1 transition-all"
            >
              <List className="w-3.5 h-3.5" /> Ver Lista
            </button>
          ) : (
            <button
              onClick={() => setVisualizacao('mapa')}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 active:scale-95 text-amber-300 font-bold rounded text-[11px] shrink-0 border border-amber-500/30 flex items-center gap-1 transition-all"
            >
              <MapIcon className="w-3.5 h-3.5" /> Ver Radar
            </button>
          )}
        </div>
      )}

      {/* Filtros e Métricas */}
      <Filtros
        combustivelSelecionado={combustivel}
        onSelecionarCombustivel={setCombustivel}
        raioKm={raioKm}
        onSelecionarRaio={setRaioKm}
        ordem={ordem}
        onSelecionarOrdem={setOrdem}
        menorPreco={menorPreco}
        precoMedio={precoMedio}
        totalPostos={postosProcessados.length}
      />

      {/* Conteúdo: Alternância entre Mapa e Lista */}
      <main className="flex-1 relative flex flex-col w-full h-[calc(100vh-210px)] min-h-[460px]">
        {visualizacao === 'mapa' ? (
          <div className="relative w-full h-full flex-1 flex flex-col">
            <Mapa
              postos={postosProcessados}
              usuarioLat={lat}
              usuarioLng={lng}
              raioKm={raioKm}
              combustivelSelecionado={combustivel}
              onSelecionarPosto={(posto) => tracarRota(posto, lat, lng)}
              postoDestino={postoDestino}
              rotaAtiva={rotaAtiva}
              estaOnline={estaOnline}
              onAlternarParaLista={() => setVisualizacao('lista')}
              onBuscarNestaArea={handleBuscarNestaArea}
              onVoltarAoGPS={obterLocalizacaoGPS}
              gpsReal={gpsReal}
              cidadeAtualNome={cidadeNome}
              carregandoPostos={sincronizandoDados}
            />

            {/* Painel de Navegação Ativa (quando um posto é clicado) */}
            {postoDestino ? (
              <PainelNavegacao
                posto={postoDestino}
                rota={rotaAtiva}
                combustivelSelecionado={combustivel}
                onEncerrarRota={() => {
                  setPostoDestino(null);
                  setRotaAtiva(null);
                }}
                rastreandoAoVivo={rastreandoAoVivo}
                onAlternarRastreamento={() => setRastreandoAoVivo(!rastreandoAoVivo)}
                estaOnline={estaOnline}
              />
            ) : (
              /* Card Flutuante com o Posto Mais Barato */
              postosProcessados.length > 0 && postosProcessados[0].precos[combustivel] && (
                <div className="absolute bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-96 z-10 bg-slate-900/95 backdrop-blur-md border border-emerald-500/40 rounded-xl p-3 shadow-2xl">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-bold text-emerald-400 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" /> Mais Barato Agora
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {postosProcessados[0].distanciaKm} km de você
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex-1 min-w-0 pr-2">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className={`text-[9px] uppercase px-1.5 py-0.5 rounded shadow-sm shrink-0 ${obterEstiloBandeira(postosProcessados[0].bandeira).badge}`}>
                          {obterEstiloBandeira(postosProcessados[0].bandeira).emoji} {postosProcessados[0].bandeira}
                        </span>
                        <h4 className="font-bold text-white text-sm truncate">
                          {postosProcessados[0].nome}
                        </h4>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">
                        {postosProcessados[0].endereco}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">Litro</span>
                      <span className="text-xl font-black text-emerald-400">
                        R$ {postosProcessados[0].precos[combustivel]?.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-2 pt-2 border-t border-slate-800">
                    <button
                      onClick={() => tracarRota(postosProcessados[0], lat, lng)}
                      className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg text-center transition-all flex items-center justify-center gap-1 shadow-md shadow-emerald-900/30"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Traçar Rota & Tempo (ETA)
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        ) : (
          <ListaPostos
            postos={postosProcessados}
            combustivelSelecionado={combustivel}
            onEditarPosto={(posto) => {
              setPostoParaEditar(posto);
              setModalAtualizarAberto(true);
            }}
            onSelecionarPostoParaNavegar={(posto) => tracarRota(posto, lat, lng)}
            estaOnline={estaOnline}
          />
        )}
      </main>

      {/* Banner de Anúncios no Rodapé (Exibido apenas para usuários Free) */}
      <BannerAnuncio
        isPro={assinatura.isPro}
        onAbrirModalPro={() => setModalProAberto(true)}
      />

      {/* Modais */}
      <CalculadoraFlex
        aberto={modalCalculadoraAberto}
        onFechar={() => setModalCalculadoraAberto(false)}
        precoGasolinaInicial={menorPreco || 5.59}
        precoEtanolInicial={postosProcessados[0]?.precos?.etanol || 3.59}
      />

      <ModalAtualizarPreco
        aberto={modalAtualizarAberto}
        onFechar={() => {
          setModalAtualizarAberto(false);
          setPostoParaEditar(null);
        }}
        postos={postosProcessados}
        postoSelecionado={postoParaEditar}
        onSalvarPreco={handleSalvarPreco}
      />

      {/* Modal do Plano PRO (R$ 14,90/mês - Sem Anúncios) */}
      <ModalPlanoPro
        aberto={modalProAberto}
        onFechar={() => setModalProAberto(false)}
        assinatura={assinatura}
        onAtualizarAssinatura={() => setAssinatura(obterStatusAssinatura())}
      />

      {/* Modal Automático de Nova Versão Encontrada */}
      {infoAtualizacao && (
        <ModalAtualizacaoDisponivel
          info={infoAtualizacao}
          onFechar={() => setInfoAtualizacao(null)}
        />
      )}
    </div>
  );
};

export default App;

import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import { 
  Layers, 
  LocateFixed, 
  Map as MapIcon, 
  Radio, 
  Search, 
  X, 
  Loader2, 
  MapPin, 
  Compass 
} from 'lucide-react';
import type { Posto, CombustivelTipo } from '../types';
import { obterEstiloBandeira } from '../types';
import type { RotaDetalhada } from '../services/routingService';
import { calcularDistanciaKm } from '../services/postoService';
import { geocodificarLocalidade, type ResultadoBuscaLocal } from '../services/gpsService';

interface MapaProps {
  postos: Posto[];
  usuarioLat: number;
  usuarioLng: number;
  raioKm: number;
  combustivelSelecionado: CombustivelTipo;
  onSelecionarPosto?: (posto: Posto) => void;
  postoDestino?: Posto | null;
  rotaAtiva?: RotaDetalhada | null;
  estaOnline?: boolean;
  onAlternarParaLista?: () => void;
  onBuscarNestaArea: (lat: number, lng: number, nomeLocalidade?: string, raioPersonalizado?: number) => void;
  onVoltarAoGPS?: () => void;
  onMudarRaioZoom?: (novoRaio: number) => void;
  gpsReal?: { lat: number; lng: number } | null;
  cidadeAtualNome?: string;
  carregandoPostos?: boolean;
}

// Configurações das camadas de satélite e ruas (Google Maps Hybrid & Vector)
const CAMADAS_MAPA = {
  satelite: {
    nome: 'Satélite',
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    maxZoom: 20,
    attribution: 'Google Satélite',
  },
  ruas: {
    nome: 'Ruas',
    url: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    maxZoom: 20,
    attribution: 'Google Maps',
  },
};

export const Mapa: React.FC<MapaProps> = ({
  postos,
  usuarioLat,
  usuarioLng,
  raioKm,
  combustivelSelecionado,
  onSelecionarPosto,
  postoDestino,
  rotaAtiva,
  estaOnline = true,
  onAlternarParaLista,
  onBuscarNestaArea,
  onVoltarAoGPS,
  onMudarRaioZoom,
  gpsReal,
  cidadeAtualNome,
  carregandoPostos = false,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const userCircleRef = useRef<L.Circle | null>(null);
  const routePolylineRef = useRef<L.Polyline | null>(null);
  const usuarioCoordsRef = useRef({ lat: usuarioLat, lng: usuarioLng });
  usuarioCoordsRef.current = { lat: usuarioLat, lng: usuarioLng };
  const ultimaCoordCentralizadaRef = useRef<{ lat: number; lng: number } | null>(null);
  const zoomTimeoutRef = useRef<any>(null);
  const raioKmRef = useRef<number>(raioKm);
  raioKmRef.current = raioKm;

  // Estados interativos
  const [tipoCamada, setTipoCamada] = useState<'satelite' | 'ruas'>('satelite');
  const [mapaDeslocado, setMapaDeslocado] = useState<boolean>(false);
  const [mostrarBotaoBuscarArea, setMostrarBotaoBuscarArea] = useState<boolean>(false);
  const [centroExploracao, setCentroExploracao] = useState<{ lat: number; lng: number } | null>(null);

  // Estados para busca antecipada por cidade/bairro
  const [termoBusca, setTermoBusca] = useState<string>('');
  const [sugestoes, setSugestoes] = useState<ResultadoBuscaLocal[]>([]);
  const [buscandoSugestoes, setBuscandoSugestoes] = useState<boolean>(false);
  const [campoBuscaFocado, setCampoBuscaFocado] = useState<boolean>(false);

  // Verifica se o usuário está visualizando/explorando uma área diferente do seu GPS físico
  const estaExplorando = Boolean(
    gpsReal && calcularDistanciaKm(gpsReal.lat, gpsReal.lng, usuarioLat, usuarioLng) > 1.2
  );

  // Debounce para autocomplete de localidades (cidades, bairros ou ruas)
  useEffect(() => {
    if (!termoBusca || termoBusca.trim().length < 2) {
      setSugestoes([]);
      return;
    }
    let cancelado = false;
    setBuscandoSugestoes(true);
    const timer = setTimeout(async () => {
      const res = await geocodificarLocalidade(termoBusca);
      if (!cancelado) {
        setSugestoes(res);
        setBuscandoSugestoes(false);
      }
    }, 350);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [termoBusca]);

  // Executa busca antecipada ao selecionar uma localidade sugerida
  const handleSelecionarSugestao = (item: ResultadoBuscaLocal) => {
    setTermoBusca('');
    setSugestoes([]);
    setCampoBuscaFocado(false);
    setMostrarBotaoBuscarArea(false);

    const map = mapInstanceRef.current;
    if (map) {
      map.flyTo([item.lat, item.lng], 14, { animate: true, duration: 1.2 });
    }

    onBuscarNestaArea(item.lat, item.lng, item.nomeFormatado);
  };

  // Dispara a busca de postos na área central atual da tela do mapa com raio proporcional ao zoom
  const handleBuscarAreaAtual = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const center = centroExploracao || { lat: map.getCenter().lat, lng: map.getCenter().lng };

    // Calcula raio real visível no nível de zoom atual da tela
    const bounds = map.getBounds();
    const northEast = bounds.getNorthEast();
    const distKm = calcularDistanciaKm(center.lat, center.lng, northEast.lat, northEast.lng);
    const raioCalculado = Math.min(50, Math.max(1.5, Math.round(distKm * 10) / 10));

    if (onMudarRaioZoom) {
      onMudarRaioZoom(raioCalculado);
    }

    setMostrarBotaoBuscarArea(false);
    setMapaDeslocado(false);
    onBuscarNestaArea(center.lat, center.lng, undefined, raioCalculado);
  };

  // Retorna à localização real do GPS do celular
  const handleVoltarAoGPS = () => {
    setMostrarBotaoBuscarArea(false);
    setMapaDeslocado(false);
    if (onVoltarAoGPS) {
      onVoltarAoGPS();
    } else {
      centralizarLocalizacao();
    }
  };

  // 1. Inicialização do mapa Leaflet
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [usuarioLat, usuarioLng],
        zoom: 14,
        zoomControl: false,
        attributionControl: false,
      });

      // Cria a camada de satélite/ruas inicial
      const camadaConfig = CAMADAS_MAPA[tipoCamada];
      const tile = L.tileLayer(camadaConfig.url, {
        subdomains: camadaConfig.subdomains,
        maxZoom: camadaConfig.maxZoom,
      }).addTo(map);
      tileLayerRef.current = tile;

      // Controle de zoom no canto superior direito
      L.control.zoom({ position: 'topright' }).addTo(map);

      // Camada para os marcadores de postos
      markersLayerRef.current = L.layerGroup().addTo(map);

      // Detecta quando o usuário arrasta o mapa para habilitar busca na nova área
      map.on('dragstart', () => {
        setMapaDeslocado(true);
      });

      map.on('dragend', () => {
        const center = map.getCenter();
        const dist = calcularDistanciaKm(
          usuarioCoordsRef.current.lat,
          usuarioCoordsRef.current.lng,
          center.lat,
          center.lng
        );
        if (dist > 0.6) {
          setCentroExploracao({ lat: center.lat, lng: center.lng });
          setMostrarBotaoBuscarArea(true);
          setMapaDeslocado(true);
        }
      });

      map.on('zoomend', () => {
        // Debounce para evitar disparos em cascata durante a animação de zoom
        if (zoomTimeoutRef.current) clearTimeout(zoomTimeoutRef.current);
        zoomTimeoutRef.current = setTimeout(() => {
          if (!mapInstanceRef.current) return;
          const bounds = mapInstanceRef.current.getBounds();
          const center = bounds.getCenter();
          const northEast = bounds.getNorthEast();
          const distKm = calcularDistanciaKm(center.lat, center.lng, northEast.lat, northEast.lng);
          const raioCalculado = Math.min(50, Math.max(1.5, Math.round(distKm * 10) / 10));

          // Notifica apenas se a alteração for significativa (evita micro-flutuações e travamentos)
          if (onMudarRaioZoom && Math.abs(raioCalculado - raioKmRef.current) >= 1.0) {
            raioKmRef.current = raioCalculado;
            onMudarRaioZoom(raioCalculado);
          }
        }, 500);

        const center = map.getCenter();
        const dist = calcularDistanciaKm(
          usuarioCoordsRef.current.lat,
          usuarioCoordsRef.current.lng,
          center.lat,
          center.lng
        );
        if (dist > 0.8) {
          setCentroExploracao({ lat: center.lat, lng: center.lng });
          setMostrarBotaoBuscarArea(true);
        }
      });

      // Permite clicar em qualquer ponto do mapa para mirar busca naquela área
      map.on('click', (e: L.LeafletMouseEvent) => {
        const dist = calcularDistanciaKm(
          usuarioCoordsRef.current.lat,
          usuarioCoordsRef.current.lng,
          e.latlng.lat,
          e.latlng.lng
        );
        if (dist > 0.4) {
          setCentroExploracao({ lat: e.latlng.lat, lng: e.latlng.lng });
          setMostrarBotaoBuscarArea(true);
          setMapaDeslocado(true);
        }
      });

      mapInstanceRef.current = map;

      // Dispara cálculos de tamanho em múltiplos instantes para evitar mapa preto em WebViews
      setTimeout(() => map.invalidateSize(), 50);
      setTimeout(() => map.invalidateSize(), 200);
      setTimeout(() => map.invalidateSize(), 600);
      setTimeout(() => map.invalidateSize(), 1200);
    }

    const resizeObserver = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize();
    });

    if (mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver.disconnect();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // 2. Alternância suave de Camada: Satélite vs Ruas
  const alternarCamada = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const proximaCamada = tipoCamada === 'satelite' ? 'ruas' : 'satelite';
    const config = CAMADAS_MAPA[proximaCamada];

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const novaCamada = L.tileLayer(config.url, {
      subdomains: config.subdomains,
      maxZoom: config.maxZoom,
    }).addTo(map);

    tileLayerRef.current = novaCamada;
    setTipoCamada(proximaCamada);
  }, [tipoCamada]);

  // 3. Função para Centralizar na Localização do Usuário
  const centralizarLocalizacao = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    map.flyTo([usuarioLat, usuarioLng], 15, {
      animate: true,
      duration: 1.0,
    });
    setMapaDeslocado(false);
  }, [usuarioLat, usuarioLng]);

  // 4. Atualização da posição do usuário (apenas quando o GPS muda de coordenadas)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    // Apenas centraliza a câmera se houver deslocamento real significativo (ex: novo GPS detectado)
    const distMudanca = ultimaCoordCentralizadaRef.current
      ? calcularDistanciaKm(
          ultimaCoordCentralizadaRef.current.lat,
          ultimaCoordCentralizadaRef.current.lng,
          usuarioLat,
          usuarioLng
        )
      : 999;

    if (!mapaDeslocado && distMudanca > 0.05) {
      map.setView([usuarioLat, usuarioLng], map.getZoom() || 14);
      ultimaCoordCentralizadaRef.current = { lat: usuarioLat, lng: usuarioLng };
    }

    // Atualiza marcador de GPS do usuário
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([usuarioLat, usuarioLng]);
    } else {
      const userIcon = L.divIcon({
        className: 'user-gps-marker',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="absolute w-8 h-8 bg-blue-500/50 rounded-full gps-pulse"></div>
            <div class="w-4 h-4 bg-blue-600 border-2 border-white rounded-full shadow-lg"></div>
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      userMarkerRef.current = L.marker([usuarioLat, usuarioLng], {
        icon: userIcon,
        zIndexOffset: 1000,
      }).addTo(map);

      userMarkerRef.current.bindPopup('<strong>📍 Sua Localização Atual</strong>');
    }
  }, [usuarioLat, usuarioLng, mapaDeslocado]);

  // Círculo translúcido do raio de busca (atualiza isoladamente sem mexer na câmera do mapa)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (userCircleRef.current) {
      userCircleRef.current.setLatLng([usuarioLat, usuarioLng]);
      userCircleRef.current.setRadius(raioKm * 1000);
    } else {
      userCircleRef.current = L.circle([usuarioLat, usuarioLng], {
        radius: raioKm * 1000,
        color: '#10b981',
        fillColor: '#10b981',
        fillOpacity: 0.1,
        weight: 1.8,
      }).addTo(map);
    }
  }, [raioKm, usuarioLat, usuarioLng]);

  // 5. Renderização dos Marcadores de Todos os Postos no Mapa
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    map.invalidateSize();

    const precosValidos = postos
      .map((p) => p.precos[combustivelSelecionado])
      .filter((p): p is number => p !== null && p !== undefined);

    const menorPreco = precosValidos.length > 0 ? Math.min(...precosValidos) : 0;
    const maiorPreco = precosValidos.length > 0 ? Math.max(...precosValidos) : 0;

    const latLngsParaEnquadrar: [number, number][] = [[usuarioLat, usuarioLng]];

    postos.forEach((posto) => {
      const preco = posto.precos[combustivelSelecionado];
      if (preco === null || preco === undefined) return;

      const distKm = posto.distanciaKm ?? Math.hypot((posto.lat - usuarioLat) * 111, (posto.lng - usuarioLng) * 111);
      // Evita afastar o zoom se houver posto salvo de outra cidade distante (limite seguro de raio)
      if (distKm <= Math.max(raioKm * 2, 40)) {
        latLngsParaEnquadrar.push([posto.lat, posto.lng]);
      }

      const isMenor = Math.abs(preco - menorPreco) < 0.01;
      const isMaior = Math.abs(preco - maiorPreco) < 0.01 && precosValidos.length > 1;
      const isDestino = postoDestino?.id === posto.id;

      // Obtém as cores e tags oficiais da bandeira do posto (Petrobras, Shell, Ipiranga, Ale, etc.)
      const estiloBandeira = obterEstiloBandeira(posto.bandeira);

      // Destaques de cores vibrantes para visualização clara no mapa de satélite e ruas
      let badgeEstilo = 'bg-slate-900/95 border-slate-600 text-white';

      if (isDestino) {
        badgeEstilo = 'bg-teal-500 border-white text-slate-950 ring-4 ring-teal-400/70 scale-110';
      } else if (isMenor) {
        badgeEstilo = 'bg-emerald-600 border-emerald-300 text-white ring-4 ring-emerald-500/50 scale-105';
      } else if (isMaior) {
        badgeEstilo = 'bg-rose-700 border-rose-400 text-white';
      } else {
        badgeEstilo = 'bg-slate-900/95 border-slate-600 text-white';
      }

      // Marcador compacto com a BANDEIRA oficial e o PREÇO
      const html = `
        <div class="custom-pin flex flex-col items-center cursor-pointer transition-transform active:scale-95">
          <div class="px-2 py-1 rounded-full border text-xs font-black shadow-2xl flex items-center gap-1.5 ${badgeEstilo}">
            <span class="text-[9px] uppercase tracking-wide px-1.5 py-0.5 rounded shadow-sm ${estiloBandeira.pinBadge}">
              ${estiloBandeira.nomeCurto}
            </span>
            <span class="font-extrabold tracking-tight">${isMenor ? '★ ' : ''}R$ ${preco.toFixed(2)}</span>
          </div>
          <div class="w-2.5 h-2.5 bg-slate-900 rotate-45 -mt-1.5 border-r border-b border-slate-700"></div>
        </div>
      `;

      const customIcon = L.divIcon({
        className: 'fuel-marker-container',
        html: html,
        iconSize: [112, 42],
        iconAnchor: [56, 42],
        popupAnchor: [0, -42],
      });

      const marker = L.marker([posto.lat, posto.lng], {
        icon: customIcon,
        zIndexOffset: isDestino ? 1600 : isMenor ? 1300 : 600,
      });

      // Clique direto no pino seleciona o posto e traça a rota
      marker.on('click', () => {
        if (onSelecionarPosto) {
          onSelecionarPosto(posto);
        }
      });

      // Popup detalhado com botão de confirmação e BANDEIRA em destaque
      const popupHtml = `
        <div class="p-2.5 min-w-[220px] font-sans text-slate-800">
          <div class="flex items-center justify-between gap-1 border-b pb-1.5 mb-1.5">
            <span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded shadow-sm ${estiloBandeira.badge}">
              ${estiloBandeira.emoji} BANDEIRA ${posto.bandeira.toUpperCase()}
            </span>
            ${isMenor ? '<span class="text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-300">★ MAIS BARATO</span>' : ''}
          </div>

          <h3 class="font-bold text-sm text-slate-900 leading-tight">${posto.nome}</h3>
          <p class="text-[11px] text-slate-600 mt-0.5">${posto.endereco} - ${posto.bairro}</p>
          <p class="text-xs font-bold text-emerald-700 mt-1">${posto.distanciaKm ? `${posto.distanciaKm} km de você` : ''}</p>

          <div class="mt-2 pt-2 border-t flex flex-col gap-1.5">
            <div class="flex items-center justify-between text-xs bg-slate-100 p-1.5 rounded">
              <span class="font-semibold text-slate-700">Preço Selecionado:</span>
              <strong class="text-emerald-700 text-sm">R$ ${preco.toFixed(2)} / L</strong>
            </div>
            <button 
              id="btn-selecionar-posto-${posto.id}"
              class="w-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold py-2 rounded-lg text-xs transition-colors shadow-md flex items-center justify-center gap-1"
            >
              Traçar Rota & Navegar ➔
            </button>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);

      marker.on('popupopen', () => {
        const btn = document.getElementById(`btn-selecionar-posto-${posto.id}`);
        if (btn && onSelecionarPosto) {
          btn.onclick = () => {
            onSelecionarPosto(posto);
            marker.closePopup();
          };
        }
      });

      layer.addLayer(marker);
    });
  }, [postos, combustivelSelecionado, postoDestino, usuarioLat, usuarioLng, onSelecionarPosto]);

  // 6. Traçado de rota veicular com Leaflet polyline
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (routePolylineRef.current) {
      routePolylineRef.current.remove();
      routePolylineRef.current = null;
    }

    if (rotaAtiva && rotaAtiva.coordenadasGeoJSON.length > 0) {
      const polyline = L.polyline(rotaAtiva.coordenadasGeoJSON, {
        color: '#10b981', // Verde esmeralda vivo sobre o satélite
        weight: 6,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map);

      routePolylineRef.current = polyline;

      map.fitBounds(polyline.getBounds(), {
        padding: [60, 60],
        maxZoom: 16,
      });
    }
  }, [rotaAtiva]);

  // 7. Função para Enquadrar Todos os Postos na Tela
  const enquadrarTodosPostos = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map || postos.length === 0) return;

    const latLngs = postos.map((p) => [p.lat, p.lng] as [number, number]);
    latLngs.push([usuarioLat, usuarioLng]);
    map.fitBounds(L.latLngBounds(latLngs), { padding: [40, 40] });
    setMapaDeslocado(false);
  }, [postos, usuarioLat, usuarioLng]);

  return (
    <div className="relative w-full h-full min-h-[420px] flex-1">
      {/* Container Leaflet com Radar Offline Grid se estiver sem internet */}
      <div 
        ref={mapContainerRef} 
        id="map-container"
        className={`w-full h-full min-h-[420px] rounded-b-xl ${!estaOnline ? 'radar-offline-grid' : ''}`} 
      />

      {/* Indicador de Radar GPS Offline */}
      {!estaOnline && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[1000] bg-slate-900/95 backdrop-blur-md border border-amber-500/50 px-3 py-1.5 rounded-full text-xs text-amber-300 font-bold shadow-2xl flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
          <span className="whitespace-nowrap">Radar GPS Offline • {postos.length} postos mapeados</span>
          {onAlternarParaLista && (
            <button
              onClick={onAlternarParaLista}
              className="ml-1 px-2 py-0.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded text-[10px] transition-all"
            >
              Ver Lista
            </button>
          )}
        </div>
      )}

      {/* Barra de Busca de Cidades / Bairros / Endereços no Topo do Mapa */}
      {estaOnline && (
        <div className="absolute top-3 left-3 right-auto z-[1000] w-64 sm:w-80">
          <div className="relative">
            <div className="flex items-center bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-xl px-2.5 py-1.5 shadow-2xl focus-within:border-emerald-500 transition-all">
              <Search className="w-3.5 h-3.5 text-emerald-400 shrink-0 mr-2" />
              <input
                type="text"
                value={termoBusca}
                onChange={(e) => setTermoBusca(e.target.value)}
                onFocus={() => setCampoBuscaFocado(true)}
                placeholder="Ver outra área (ex: Campinas, Santos...)"
                className="bg-transparent border-none outline-none text-white placeholder-slate-400 w-full text-xs"
              />
              {buscandoSugestoes && <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0 ml-1" />}
              {termoBusca && (
                <button
                  onClick={() => {
                    setTermoBusca('');
                    setSugestoes([]);
                  }}
                  className="text-slate-400 hover:text-white ml-1 p-0.5"
                  title="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Menu Dropdown de Sugestões de Localidades */}
            {campoBuscaFocado && sugestoes.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1.5 bg-slate-900/98 backdrop-blur-xl border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden z-[1001] max-h-60 overflow-y-auto divide-y divide-slate-800">
                {sugestoes.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSelecionarSugestao(s)}
                    className="w-full text-left px-3 py-2.5 hover:bg-slate-800/90 flex items-center gap-2 text-xs text-slate-200 transition-colors"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="truncate">
                      <span className="font-semibold text-white block truncate">{s.nomeFormatado}</span>
                      <span className="text-[10px] text-slate-400">{s.cidade} - {s.uf}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Botão Flutuante Central: BUSCAR POSTOS NESTA ÁREA (quando o mapa for movido) */}
      {mostrarBotaoBuscarArea && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[1000] animate-bounce">
          <button
            onClick={handleBuscarAreaAtual}
            disabled={carregandoPostos}
            className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white font-black text-xs px-4 py-2 rounded-full shadow-2xl flex items-center gap-2 border border-emerald-400 ring-4 ring-emerald-500/30 transition-all cursor-pointer"
          >
            {carregandoPostos ? (
              <Loader2 className="w-4 h-4 text-white animate-spin" />
            ) : (
              <Search className="w-4 h-4 text-white" />
            )}
            <span>{carregandoPostos ? 'Mapeando postos...' : 'Buscar postos nesta área'}</span>
          </button>
        </div>
      )}

      {/* Indicador de Modo Exploração com botão de retorno rápido ao GPS */}
      {estaExplorando && !mostrarBotaoBuscarArea && (
        <div className="absolute top-14 left-3 z-[999] bg-slate-900/95 backdrop-blur-md border border-amber-500/50 rounded-xl px-2.5 py-1.5 text-[11px] text-amber-200 shadow-2xl flex items-center gap-2 max-w-[260px] sm:max-w-xs">
          <Compass className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-spin" style={{ animationDuration: '8s' }} />
          <span className="truncate">
            Área: <strong className="text-white">{cidadeAtualNome || 'Explorando'}</strong>
          </span>
          <button
            onClick={handleVoltarAoGPS}
            className="ml-auto px-2 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded text-[10px] shrink-0 shadow transition-all"
            title="Voltar para a localização do meu GPS"
          >
            Meu GPS
          </button>
        </div>
      )}

      {/* Legenda Compacta de Cores no Canto Inferior Esquerdo */}
      <div className="hidden sm:flex absolute bottom-3 left-3 z-[990] bg-slate-900/90 backdrop-blur-md border border-slate-700/80 px-2.5 py-1 rounded-lg text-[10px] text-white shadow-xl items-center gap-2.5 pointer-events-none">
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-emerald-500 ring-1 ring-emerald-400/40"></div>
          <span className="font-semibold text-emerald-300">Mais Barato</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-amber-500"></div>
          <span className="text-amber-300">Médio</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-rose-500"></div>
          <span className="text-rose-300">Mais Alto</span>
        </div>
      </div>

      {/* Barra de Controles Superiores Flutuantes (Direita) */}
      <div className="absolute top-3 right-14 z-[1000] flex items-center gap-2">
        {/* Botão de Alternar Camada (Satélite / Ruas) ou Indicador Radar se offline */}
        {estaOnline ? (
          <button
            onClick={alternarCamada}
            className="bg-slate-900/95 hover:bg-slate-800 active:scale-95 text-cyan-300 border border-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-bold shadow-xl backdrop-blur-md transition-all flex items-center gap-1.5"
            title={`Trocar para modo ${tipoCamada === 'satelite' ? 'Ruas' : 'Satélite'}`}
          >
            {tipoCamada === 'satelite' ? (
              <>
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">Satélite</span>
              </>
            ) : (
              <>
                <MapIcon className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Ruas</span>
              </>
            )}
          </button>
        ) : (
          <div className="bg-slate-900/95 border border-amber-500/40 px-2.5 py-1.5 rounded-lg text-xs font-bold text-amber-300 shadow-xl backdrop-blur-md flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Radar</span>
          </div>
        )}

        {/* Botão de Enquadrar Todos os Postos */}
        {postos.length > 0 && (
          <button
            onClick={enquadrarTodosPostos}
            className="bg-slate-900/95 hover:bg-slate-800 active:scale-95 text-emerald-400 border border-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-bold shadow-xl backdrop-blur-md transition-all flex items-center gap-1"
            title="Ver todos os postos na tela"
          >
            <span>🎯 Enquadrar</span>
          </button>
        )}

        {/* Botão Fixo de Centralizar Localização / Voltar ao GPS */}
        <button
          onClick={handleVoltarAoGPS}
          className="bg-slate-900/95 hover:bg-slate-800 active:scale-95 text-blue-400 border border-slate-700 p-2 rounded-lg shadow-xl backdrop-blur-md transition-all flex items-center justify-center"
          title={estaExplorando ? "Voltar ao Meu GPS" : "Centralizar Minha Localização"}
        >
          <LocateFixed className="w-4 h-4 text-blue-400" />
        </button>
      </div>
    </div>
  );
};

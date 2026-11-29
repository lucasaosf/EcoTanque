import React from 'react';
import type { CombustivelTipo } from '../types';
import { Flame, Zap, Truck, Wind, Radar } from 'lucide-react';

interface FiltrosProps {
  combustivelSelecionado: CombustivelTipo;
  onSelecionarCombustivel: (tipo: CombustivelTipo) => void;
  raioKm?: number;
  totalPostos?: number;
}

const COMBUSTIVEIS: { id: CombustivelTipo; label: string; icon: any; cor: string }[] = [
  { id: 'gasolina_comum', label: 'Gasolina', icon: Flame, cor: 'text-amber-400' },
  { id: 'etanol', label: 'Etanol', icon: Zap, cor: 'text-emerald-400' },
  { id: 'gasolina_aditivada', label: 'Aditivada', icon: Flame, cor: 'text-orange-400' },
  { id: 'diesel_s10', label: 'Diesel S10', icon: Truck, cor: 'text-blue-400' },
  { id: 'gnv', label: 'GNV', icon: Wind, cor: 'text-teal-400' },
];

export const Filtros: React.FC<FiltrosProps> = ({
  combustivelSelecionado,
  onSelecionarCombustivel,
  raioKm,
  totalPostos,
}) => {
  return (
    <div className="bg-slate-900/95 border-b border-slate-800/90 py-2 px-3 sm:px-4 shadow-sm">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
        {/* Seletor Super Limpo de Combustíveis (apenas os tipos) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {COMBUSTIVEIS.map((c) => {
            const Icon = c.icon;
            const ativo = combustivelSelecionado === c.id;
            return (
              <button
                key={c.id}
                onClick={() => onSelecionarCombustivel(c.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  ativo
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20 font-bold scale-102 ring-2 ring-emerald-400/40'
                    : 'bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700/80 border border-slate-700/70'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${ativo ? 'text-slate-950' : c.cor}`} />
                <span>{c.label}</span>
              </button>
            );
          })}
        </div>

        {/* Indicador de Raio Automático Ajustado pelo Zoom do Mapa */}
        {raioKm !== undefined && (
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400 bg-slate-950/60 px-2.5 py-1 rounded-full border border-slate-800 shrink-0">
            <Radar className="w-3 h-3 text-emerald-400" />
            <span>Raio do zoom: <strong className="text-emerald-300">{raioKm} km</strong></span>
            {totalPostos !== undefined && (
              <span className="text-slate-500">• {totalPostos} postos</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export type WalkthroughVisualKind =
  | 'breaker'
  | 'key'
  | 'drainer'
  | 'exit'
  | 'locker'
  | 'scare_flash'
  | 'items';

export interface WalkthroughVisualCard {
  kind: WalkthroughVisualKind;
  label: string;
  caption: string;
}

export function renderWalkthroughVisualSvg(kind: WalkthroughVisualKind): string {
  switch (kind) {
    case 'breaker':
      return `
        <svg class="wt-vis-svg" viewBox="0 0 88 76" aria-hidden="true">
          <ellipse cx="44" cy="65" rx="28" ry="6" fill="rgba(245,158,11,0.22)" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="4 3"/>
          <rect x="27" y="18" width="34" height="44" rx="3" fill="#3a404a" stroke="#6c7684" stroke-width="1.6"/>
          <rect x="33" y="24" width="22" height="10" rx="1.5" fill="#181c22"/>
          <rect x="36" y="27" width="16" height="4" rx="1" fill="#fbbf24"/>
          <rect x="41" y="7" width="6" height="12" rx="1.5" fill="#c29238" stroke="#fde68a" stroke-width="1"/>
          <circle cx="44" cy="7" r="4.5" fill="#f59e0b"/>
          <path d="M46 39 L40 48 H45 L42 56 L50 45 H45 Z" fill="#fde047"/>
        </svg>
      `;
    case 'key':
      return `
        <svg class="wt-vis-svg" viewBox="0 0 88 76" aria-hidden="true">
          <ellipse cx="44" cy="65" rx="26" ry="5.5" fill="rgba(250,204,21,0.22)" stroke="#facc15" stroke-width="1.5"/>
          <path d="M26 56 L31 28 H57 L62 56 Z" fill="#2d333d" stroke="#57606f" stroke-width="1.4"/>
          <circle cx="34" cy="23" r="8.5" fill="none" stroke="#fbbf24" stroke-width="3.2"/>
          <circle cx="34" cy="23" r="3" fill="#fef08a"/>
          <rect x="42" y="21.5" width="22" height="4" rx="1.5" fill="#fbbf24"/>
          <rect x="55" y="25" width="3.5" height="6" rx="1" fill="#fbbf24"/>
          <rect x="60.5" y="25" width="3.5" height="4.5" rx="1" fill="#fbbf24"/>
          <text x="44" y="47" text-anchor="middle" fill="#fde68a" font-size="8" font-family="monospace" font-weight="bold">KEY / CARD</text>
        </svg>
      `;
    case 'drainer':
      return `
        <svg class="wt-vis-svg" viewBox="0 0 88 76" aria-hidden="true">
          <ellipse cx="44" cy="65" rx="28" ry="6" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.5"/>
          <rect x="40" y="34" width="8" height="30" rx="2" fill="#566475" stroke="#8594a6" stroke-width="1.2"/>
          <rect x="33" y="60" width="22" height="5" rx="1.5" fill="#3b4450"/>
          <circle cx="44" cy="28" r="17" fill="none" stroke="#ef4444" stroke-width="4.5"/>
          <line x1="44" y1="12" x2="44" y2="44" stroke="#b91c1c" stroke-width="3"/>
          <line x1="28" y1="28" x2="60" y2="28" stroke="#b91c1c" stroke-width="3"/>
          <circle cx="44" cy="28" r="4.5" fill="#fca5a5" stroke="#7f1d1d" stroke-width="1.4"/>
          <path d="M18 59 Q28 55 36 59 T54 59 T70 59" fill="none" stroke="#38bdf8" stroke-width="1.8" opacity="0.8"/>
        </svg>
      `;
    case 'exit':
      return `
        <svg class="wt-vis-svg" viewBox="0 0 88 76" aria-hidden="true">
          <rect x="23" y="13" width="42" height="54" rx="2" fill="#182c21" stroke="#34d399" stroke-width="2.4"/>
          <rect x="29" y="19" width="30" height="44" rx="1.5" fill="#102018" stroke="#10b981" stroke-width="1.2"/>
          <rect x="30" y="4" width="28" height="10" rx="2" fill="#065f46" stroke="#6ee7b7" stroke-width="1.2"/>
          <text x="44" y="11.5" text-anchor="middle" fill="#a7f3d0" font-size="7.5" font-family="monospace" font-weight="bold">EXIT</text>
          <circle cx="53" cy="42" r="2.6" fill="#6ee7b7"/>
          <path d="M44 49 L44 33 M39 38 L44 33 L49 38" fill="none" stroke="#34d399" stroke-width="2" stroke-linecap="round"/>
        </svg>
      `;
    case 'locker':
      return `
        <svg class="wt-vis-svg" viewBox="0 0 88 76" aria-hidden="true">
          <rect x="26" y="10" width="36" height="56" rx="2" fill="#525b66" stroke="#9aa4b2" stroke-width="1.6"/>
          <rect x="31" y="15" width="26" height="47" fill="#313842" stroke="#6b7584" stroke-width="1.2"/>
          <line x1="35" y1="22" x2="53" y2="22" stroke="#1e2329" stroke-width="2"/>
          <line x1="35" y1="27" x2="53" y2="27" stroke="#1e2329" stroke-width="2"/>
          <line x1="35" y1="32" x2="53" y2="32" stroke="#1e2329" stroke-width="2"/>
          <rect x="52" y="39" width="3" height="9" rx="1" fill="#cbd5e1"/>
          <text x="44" y="55" text-anchor="middle" fill="#e2e8f0" font-size="7" font-family="monospace" font-weight="bold">HIDE</text>
        </svg>
      `;
    case 'scare_flash':
      return `
        <svg class="wt-vis-svg wt-vis-wide" viewBox="0 0 160 66" aria-hidden="true">
          <polygon points="44,33 114,12 114,54" fill="rgba(254,240,138,0.28)"/>
          <rect x="14" y="27" width="24" height="12" rx="2" fill="#3f4652" stroke="#94a3b8" stroke-width="1.4"/>
          <rect x="36" y="25" width="8" height="16" rx="1.5" fill="#fde047"/>
          <ellipse cx="126" cy="34" rx="15" ry="20" fill="#1c1917" stroke="#ef4444" stroke-width="1.8"/>
          <circle cx="120" cy="27" r="2.6" fill="#fef08a"/>
          <circle cx="131" cy="27" r="2.6" fill="#fef08a"/>
          <path d="M119 39 Q126 35 133 39" fill="none" stroke="#ef4444" stroke-width="1.8"/>
          <path d="M144 26 L154 20 M145 35 L156 35 M144 44 L154 50" stroke="#f87171" stroke-width="2" stroke-linecap="round"/>
          <text x="79" y="61" text-anchor="middle" fill="#fde68a" font-size="8.5" font-family="monospace" font-weight="bold">≤ 2.5m IN FACE = SCARED!</text>
        </svg>
      `;
    case 'items':
      return `
        <svg class="wt-vis-svg wt-vis-wide" viewBox="0 0 180 62" aria-hidden="true">
          <rect x="12" y="14" width="38" height="28" rx="3" fill="#d6d3cb" stroke="#94a3b8" stroke-width="1.4"/>
          <rect x="27" y="19" width="8" height="18" rx="1" fill="#dc2626"/>
          <rect x="22" y="24" width="18" height="8" rx="1" fill="#dc2626"/>
          <text x="31" y="54" text-anchor="middle" fill="#fca5a5" font-size="8" font-family="monospace">+1 HP</text>

          <rect x="78" y="12" width="22" height="30" rx="4" fill="#38bdf8" stroke="#bae6fd" stroke-width="1.4"/>
          <rect x="83" y="7" width="12" height="6" rx="1" fill="#f59e0b"/>
          <text x="89" y="54" text-anchor="middle" fill="#7dd3fc" font-size="8" font-family="monospace">MIND+RUN</text>

          <rect x="136" y="15" width="24" height="27" rx="3" fill="#27272a" stroke="#facc15" stroke-width="1.6"/>
          <rect x="143" y="10" width="10" height="5" rx="1" fill="#e4e4e7"/>
          <rect x="136" y="24" width="24" height="7" fill="#facc15"/>
          <text x="148" y="54" text-anchor="middle" fill="#fde047" font-size="8" font-family="monospace">+LIGHT</text>
        </svg>
      `;
  }
}

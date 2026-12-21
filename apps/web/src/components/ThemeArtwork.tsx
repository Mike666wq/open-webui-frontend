import { getThemeMeta, type SceneId, type ThemePreset } from '../lib/theme';

/**
 * Multi-layer, theme-matched vector artwork for the Home Hero banner and Auth header.
 * Strictly pointer-events-none and aria-hidden so foreground typography stays crisp and readable.
 */
export function HeroArtwork({ preset, scene }: { preset: ThemePreset; scene: SceneId }) {
  const effective: ThemePreset | SceneId = preset === 'auto-scene' ? scene : preset;

  if (effective === 'paper') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-85">
        <circle cx="332" cy="54" r="28" fill="var(--wb-hero-accent)" />
        {/* Layered ink-wash mountains */}
        <path d="M90 200 Q175 110 265 148 T420 120 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.55" />
        <path d="M165 200 Q250 125 335 158 T420 142 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.85" />
        {/* Distant birds / crane strokes */}
        <path d="M250 62 q6 -6 12 0 q6 -6 12 0" fill="none" stroke="var(--wb-hero-muted)" strokeWidth="1.2" opacity="0.5" />
        <path d="M278 78 q5 -4 10 0 q5 -4 10 0" fill="none" stroke="var(--wb-hero-muted)" strokeWidth="1" opacity="0.4" />
        {/* Vermilion square seal stamp */}
        <g transform="translate(366, 28)">
          <rect width="26" height="26" rx="3" fill="var(--wb-ornament)" opacity="0.82" />
          <rect x="2.5" y="2.5" width="21" height="21" rx="2" fill="none" stroke="#fff8f0" strokeWidth="0.8" opacity="0.65" />
          <text x="13" y="17.5" textAnchor="middle" fill="#fff8f0" fontSize="11" fontFamily="Songti SC, STSong, serif" fontWeight="700">阅</text>
        </g>
        {/* Minimal pine twig */}
        <path d="M350 200 Q356 158 378 134" fill="none" stroke="var(--wb-accent)" strokeWidth="1.6" opacity="0.45" />
        <path d="M362 162 L390 156 M368 148 L394 140 M358 176 L342 168" fill="none" stroke="var(--wb-accent)" strokeWidth="1.2" opacity="0.38" />
      </svg>
    );
  }

  if (effective === 'sakura') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Soft blossom moon disc */}
        <circle cx="332" cy="68" r="44" fill="var(--wb-hero-accent)" opacity="0.7" />
        {/* Gentle hill wash */}
        <path d="M120 200 Q240 132 420 158 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.45" />
        {/* Curved sakura branch */}
        <path d="M420 22 Q348 36 285 78 T188 106" fill="none" stroke="#7c4a58" strokeWidth="2.4" strokeLinecap="round" opacity="0.45" />
        <path d="M328 52 Q348 82 362 104" fill="none" stroke="#7c4a58" strokeWidth="1.4" strokeLinecap="round" opacity="0.4" />
        {/* Layered 5-petal blossoms */}
        {[
          { x: 356, y: 38, s: 1.1 },
          { x: 312, y: 60, s: 0.9 },
          { x: 266, y: 86, s: 0.75 },
          { x: 362, y: 100, s: 0.85 },
          { x: 392, y: 64, s: 0.7 },
        ].map((b, i) => (
          <g key={i} transform={`translate(${b.x}, ${b.y}) scale(${b.s})`}>
            {[0, 72, 144, 216, 288].map((deg) => (
              <ellipse key={deg} cx="0" cy="-8" rx="4.6" ry="7.2" fill="#e892af" opacity="0.72" transform={`rotate(${deg})`} />
            ))}
            <circle r="3" fill="#b8426b" opacity="0.7" />
          </g>
        ))}
        {/* Drifting petals */}
        <g className="wb-art-float">
          <ellipse cx="222" cy="136" rx="5" ry="2.6" fill="#e892af" opacity="0.75" transform="rotate(-24 222 136)" />
          <ellipse cx="298" cy="128" rx="4.5" ry="2.2" fill="#d96b91" opacity="0.65" transform="rotate(32 298 128)" />
          <ellipse cx="246" cy="54" rx="4" ry="2" fill="#e892af" opacity="0.55" transform="rotate(18 246 54)" />
        </g>
      </svg>
    );
  }

  if (effective === 'sepia') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-80">
        {/* Astrolabe / compass arcs */}
        <circle cx="332" cy="100" r="76" fill="none" stroke="var(--wb-ornament)" strokeWidth="1" strokeDasharray="4 4" opacity="0.55" />
        <circle cx="332" cy="100" r="56" fill="none" stroke="var(--wb-ornament)" strokeWidth="1.2" opacity="0.45" />
        <circle cx="332" cy="100" r="32" fill="var(--wb-hero-accent)" opacity="0.5" />
        <path d="M332 16 L332 184 M248 100 L416 100" stroke="var(--wb-ornament)" strokeWidth="0.9" opacity="0.4" />
        {/* Pressed botanical leaf sprig */}
        <path d="M294 182 Q328 122 362 56" fill="none" stroke="var(--wb-accent)" strokeWidth="1.6" opacity="0.5" />
        <path d="M312 150 Q290 142 296 124 Q314 130 312 150 Z" fill="var(--wb-ornament)" opacity="0.4" />
        <path d="M330 116 Q356 112 354 92 Q334 96 330 116 Z" fill="var(--wb-ornament)" opacity="0.45" />
        <path d="M346 84 Q326 74 334 56 Q350 64 346 84 Z" fill="var(--wb-ornament)" opacity="0.35" />
        {/* Ornamental corner frame */}
        <path d="M398 16 L398 38 M398 16 L376 16" stroke="var(--wb-ornament)" strokeWidth="1.5" opacity="0.6" />
        <path d="M398 184 L398 162 M398 184 L376 184" stroke="var(--wb-ornament)" strokeWidth="1.5" opacity="0.6" />
      </svg>
    );
  }

  if (effective === 'editorial') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-85">
        {/* Swiss Bauhaus grid & arcs */}
        <line x1="250" y1="0" x2="250" y2="200" stroke="var(--wb-accent)" strokeWidth="0.8" opacity="0.18" />
        <line x1="330" y1="0" x2="330" y2="200" stroke="var(--wb-accent)" strokeWidth="0.8" opacity="0.18" />
        <line x1="180" y1="100" x2="420" y2="100" stroke="var(--wb-accent)" strokeWidth="0.8" opacity="0.18" />
        <circle cx="330" cy="100" r="64" fill="var(--wb-hero-accent)" opacity="0.55" />
        <path d="M330 36 A64 64 0 0 1 394 100 L330 100 Z" fill="var(--wb-accent)" opacity="0.18" />
        <rect x="278" y="100" width="52" height="52" fill="none" stroke="var(--wb-accent)" strokeWidth="1.5" opacity="0.35" />
        <circle cx="394" cy="42" r="8" fill="var(--wb-ornament)" opacity="0.55" />
        <rect x="250" y="36" width="12" height="12" fill="var(--wb-ornament)" opacity="0.35" />
      </svg>
    );
  }

  if (effective === 'aurora') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        <defs>
          <linearGradient id="wb-aurora-silk-1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#6d5ce7" stopOpacity="0.32" />
            <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#f472b6" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <path d="M120 200 C180 80, 260 150, 420 34 L420 200 Z" fill="url(#wb-aurora-silk-1)" />
        <circle cx="342" cy="76" r="56" fill="none" stroke="#6d5ce7" strokeWidth="1" opacity="0.25" />
        <circle cx="342" cy="76" r="34" fill="#ffffff" opacity="0.35" />
        <g className="wb-art-float">
          <circle cx="272" cy="54" r="7" fill="#6d5ce7" opacity="0.3" />
          <circle cx="386" cy="118" r="10" fill="#ec4899" opacity="0.22" />
          <circle cx="242" cy="128" r="5" fill="#0ea5e9" opacity="0.35" />
        </g>
      </svg>
    );
  }

  if (effective === 'ink' || effective === 'night') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Crescent moon with soft halo */}
        <circle cx="336" cy="58" r="40" fill="var(--wb-hero-accent)" opacity="0.28" />
        <circle cx="336" cy="58" r="24" fill="#dce8f5" opacity="0.92" />
        <circle cx="346" cy="50" r="22" fill="var(--wb-hero-from)" />
        {/* Constellation lines & twinkling stars */}
        <polyline points="200,48 242,32 276,68 238,94" fill="none" stroke="var(--wb-ornament)" strokeWidth="0.9" opacity="0.35" />
        <g className="wb-art-twinkle" fill="#e8f1fb">
          <circle cx="200" cy="48" r="2" />
          <circle cx="242" cy="32" r="2.4" />
          <circle cx="276" cy="68" r="1.8" />
          <circle cx="238" cy="94" r="1.6" />
          <circle cx="384" cy="36" r="1.5" />
          <circle cx="304" cy="28" r="1.3" />
          <circle cx="396" cy="96" r="1.8" />
        </g>
        {/* Quiet mountain silhouettes */}
        <path d="M110 200 Q220 116 330 152 T420 132 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.55" />
        <path d="M190 200 Q290 134 420 162 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.8" />
      </svg>
    );
  }

  if (effective === 'forest') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-85">
        {/* Forest moon */}
        <circle cx="298" cy="58" r="32" fill="var(--wb-hero-accent)" opacity="0.55" />
        {/* Layered bamboo stalks */}
        <g stroke="var(--wb-ornament)" strokeWidth="4" strokeLinecap="round" opacity="0.32">
          <line x1="346" y1="200" x2="340" y2="8" />
          <line x1="378" y1="200" x2="388" y2="24" />
        </g>
        <g stroke="var(--wb-ornament)" strokeWidth="2.4" opacity="0.24">
          <line x1="316" y1="200" x2="310" y2="62" />
        </g>
        {/* Bamboo leaves */}
        <path d="M342 74 Q320 68 308 82 Q326 84 342 74 Z" fill="var(--wb-ornament)" opacity="0.45" />
        <path d="M342 74 Q358 58 372 64 Q356 76 342 74 Z" fill="var(--wb-ornament)" opacity="0.38" />
        <path d="M384 102 Q364 96 352 108 Q368 112 384 102 Z" fill="var(--wb-ornament)" opacity="0.4" />
        <path d="M384 102 Q402 90 416 98 Q398 108 384 102 Z" fill="var(--wb-ornament)" opacity="0.35" />
        {/* Firefly specks */}
        <g className="wb-art-twinkle" fill="#b7f0d4">
          <circle cx="256" cy="112" r="2.2" />
          <circle cx="288" cy="146" r="1.8" />
          <circle cx="364" cy="138" r="2" />
          <circle cx="232" cy="72" r="1.5" />
        </g>
        <path d="M130 200 Q250 144 420 164 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.45" />
      </svg>
    );
  }

  if (effective === 'espresso') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Warm desk lamp light cone */}
        <polygon points="326,48 228,200 416,200" fill="var(--wb-hero-accent)" opacity="0.32" />
        <path d="M300 48 Q326 22 352 48 Z" fill="var(--wb-ornament)" opacity="0.82" />
        <line x1="326" y1="0" x2="326" y2="28" stroke="var(--wb-ornament)" strokeWidth="2" opacity="0.6" />
        {/* Stacked books */}
        <rect x="262" y="168" width="94" height="14" rx="2" fill="var(--wb-ornament)" opacity="0.38" />
        <rect x="272" y="152" width="76" height="14" rx="2" fill="var(--wb-ornament)" opacity="0.52" />
        {/* Coffee cup + gentle steam */}
        <g transform="translate(362, 146)">
          <rect x="0" y="12" width="26" height="22" rx="4" fill="#d9974c" opacity="0.55" />
          <path d="M26 16 Q34 16 34 22 Q34 28 26 28" fill="none" stroke="#d9974c" strokeWidth="2.4" opacity="0.55" />
          <g className="wb-art-float" fill="none" stroke="#f0cba0" strokeWidth="1.4" strokeLinecap="round" opacity="0.55">
            <path d="M8 6 Q4 -2 9 -8" />
            <path d="M18 4 Q14 -4 19 -10" />
          </g>
        </g>
      </svg>
    );
  }

  if (effective === 'cyber') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Segmented synthwave prism sun */}
        <circle cx="332" cy="86" r="46" fill="var(--wb-hero-accent)" opacity="0.55" />
        <circle cx="332" cy="86" r="34" fill="#38bdf8" opacity="0.22" />
        <g fill="var(--wb-hero-from)">
          <rect x="284" y="92" width="96" height="3" />
          <rect x="284" y="102" width="96" height="4" />
          <rect x="284" y="113" width="96" height="5" />
        </g>
        {/* Perspective horizon grid */}
        <g stroke="#38bdf8" strokeWidth="0.9" opacity="0.35">
          <line x1="120" y1="138" x2="420" y2="138" />
          <line x1="120" y1="154" x2="420" y2="154" />
          <line x1="120" y1="176" x2="420" y2="176" />
          <line x1="332" y1="138" x2="180" y2="200" />
          <line x1="332" y1="138" x2="260" y2="200" />
          <line x1="332" y1="138" x2="332" y2="200" />
          <line x1="332" y1="138" x2="404" y2="200" />
        </g>
        {/* Circuit trace lines & nodes */}
        <polyline points="200,40 242,40 264,62 292,62" fill="none" stroke="#8b5cf6" strokeWidth="1.2" opacity="0.55" />
        <circle cx="200" cy="40" r="3" fill="#38bdf8" opacity="0.85" className="wb-art-twinkle" />
        <circle cx="292" cy="62" r="2.5" fill="#a78bfa" opacity="0.85" />
        {/* Tiny HUD prompt glyph */}
        <text x="366" y="34" fill="#7ee0fa" fontSize="11" fontFamily="ui-monospace, monospace" opacity="0.65">&gt;_</text>
      </svg>
    );
  }

  if (effective === 'jade') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        <defs>
          <linearGradient id="wb-jade-mtn-far" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1f7a6d" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#a7d7c5" stopOpacity="0.18" />
          </linearGradient>
          <linearGradient id="wb-jade-mtn-near" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#14665c" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#5aa994" stopOpacity="0.22" />
          </linearGradient>
        </defs>
        {/* Warm mineral silk sun */}
        <circle cx="344" cy="48" r="24" fill="#c9a259" opacity="0.28" />
        {/* Layered mineral blue-green Shan-Shui peaks */}
        <path d="M80 200 Q150 96 226 138 T340 92 T420 128 L420 200 Z" fill="url(#wb-jade-mtn-far)" />
        <path d="M138 200 Q218 112 296 152 T420 108 L420 200 Z" fill="url(#wb-jade-mtn-near)" />
        <path d="M210 200 Q292 146 420 162 L420 200 Z" fill="#14665c" opacity="0.28" />
        {/* Subtle gold-ochre mist bands */}
        <ellipse cx="268" cy="148" rx="76" ry="8" fill="#f5f2e6" opacity="0.52" className="wb-art-float" />
        <ellipse cx="352" cy="132" rx="52" ry="6" fill="#f5f2e6" opacity="0.4" />
        {/* Jade seal mark */}
        <g transform="translate(372, 26)">
          <rect width="24" height="24" rx="3" fill="#14665c" opacity="0.72" />
          <text x="12" y="16.5" textAnchor="middle" fill="#f6faf7" fontSize="11" fontFamily="Songti SC, STSong, serif" fontWeight="700">山</text>
        </g>
      </svg>
    );
  }

  if (effective === 'palace') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Warm gilt moon/halo */}
        <circle cx="336" cy="58" r="38" fill="#b58220" opacity="0.18" />
        {/* Distant vermilion wall base */}
        <rect x="210" y="156" width="210" height="44" fill="#9e2a25" opacity="0.22" />
        <line x1="210" y1="156" x2="420" y2="156" stroke="#b58220" strokeWidth="2.5" opacity="0.45" />
        {/* Upper glazed-tile eaves silhouette */}
        <path d="M226 112 Q284 106 330 78 Q376 106 420 112 L420 120 Q368 118 330 92 Q292 118 226 120 Z" fill="#b58220" opacity="0.5" />
        {/* Lower grand eaves */}
        <path d="M188 152 Q264 146 330 118 Q390 144 420 150 L420 158 Q376 156 330 132 Q282 156 188 158 Z" fill="#9e2a25" opacity="0.42" />
        {/* Ridge ornament dots */}
        <circle cx="330" cy="76" r="3.5" fill="#b58220" opacity="0.72" />
        {/* Subtle lattice columns */}
        <g stroke="#9e2a25" strokeWidth="3" opacity="0.24">
          <line x1="268" y1="158" x2="268" y2="200" />
          <line x1="330" y1="158" x2="330" y2="200" />
          <line x1="392" y1="158" x2="392" y2="200" />
        </g>
        {/* Minimal diamond emblem */}
        <path d="M380 34 L388 42 L380 50 L372 42 Z" fill="none" stroke="#9a6c16" strokeWidth="1.4" opacity="0.58" />
      </svg>
    );
  }

  if (effective === 'lavender') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Soft dusk sky orb */}
        <circle cx="338" cy="54" r="36" fill="#c4b5fd" opacity="0.42" />
        <circle cx="338" cy="54" r="20" fill="#fbf9ff" opacity="0.55" />
        {/* Perspective lilac field rows */}
        <path d="M120 200 Q240 128 420 142 L420 200 Z" fill="#a78bfa" opacity="0.24" />
        <g stroke="#6244ab" strokeWidth="2.4" strokeLinecap="round" opacity="0.26">
          <path d="M190 200 Q276 164 420 156" fill="none" />
          <path d="M236 200 Q312 172 420 166" fill="none" />
          <path d="M286 200 Q348 180 420 176" fill="none" />
          <path d="M342 200 Q382 188 420 186" fill="none" />
        </g>
        {/* Stylized lavender stems */}
        {[
          { x: 300, y: 126, h: 42 },
          { x: 332, y: 112, h: 52 },
          { x: 368, y: 120, h: 46 },
        ].map((s, idx) => (
          <g key={idx}>
            <line x1={s.x} y1={s.y + s.h} x2={s.x} y2={s.y} stroke="#6244ab" strokeWidth="1.4" opacity="0.45" />
            <ellipse cx={s.x} cy={s.y + 4} rx="4" ry="8" fill="#7c5cc4" opacity="0.5" />
            <ellipse cx={s.x - 4} cy={s.y + 14} rx="3.2" ry="5" fill="#9f82db" opacity="0.52" />
            <ellipse cx={s.x + 4} cy={s.y + 16} rx="3.2" ry="5" fill="#9f82db" opacity="0.48" />
          </g>
        ))}
        {/* Floating dusk motes */}
        <g className="wb-art-float" fill="#7c5cc4" opacity="0.42">
          <circle cx="248" cy="86" r="3" />
          <circle cx="276" cy="58" r="2.2" />
          <circle cx="388" cy="76" r="3.4" />
        </g>
      </svg>
    );
  }

  if (effective === 'ocean') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-90">
        {/* Soft underwater light shaft */}
        <polygon points="318,0 242,200 398,200" fill="#2dd4bf" opacity="0.08" />
        {/* Layered wave curves */}
        <path d="M110 144 Q190 120 270 144 T420 132 L420 200 L110 200 Z" fill="#0e6f91" opacity="0.28" />
        <path d="M140 164 Q225 140 310 164 T420 154 L420 200 L140 200 Z" fill="#0b5975" opacity="0.42" />
        <path d="M110 144 Q190 120 270 144 T420 132" fill="none" stroke="#2dd4bf" strokeWidth="1.2" opacity="0.42" />
        <path d="M140 164 Q225 140 310 164 T420 154" fill="none" stroke="#79dcf7" strokeWidth="1" opacity="0.34" />
        {/* Bioluminescent drifting specks */}
        <g className="wb-art-twinkle" fill="#5eead4">
          <circle cx="256" cy="74" r="2.4" opacity="0.8" />
          <circle cx="308" cy="48" r="1.8" opacity="0.65" />
          <circle cx="352" cy="86" r="2.6" opacity="0.85" />
          <circle cx="386" cy="54" r="1.6" opacity="0.6" />
          <circle cx="294" cy="112" r="2" opacity="0.7" />
          <circle cx="366" cy="126" r="1.5" opacity="0.75" />
        </g>
        {/* Subtle ripple ring */}
        <circle cx="352" cy="86" r="12" fill="none" stroke="#2dd4bf" strokeWidth="0.9" opacity="0.35" />
      </svg>
    );
  }

  if (effective === 'oled') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-65">
        {/* Ultra-minimal crisp concentric rings */}
        <circle cx="348" cy="100" r="68" fill="none" stroke="#ffffff" strokeWidth="0.7" opacity="0.16" />
        <circle cx="348" cy="100" r="42" fill="none" stroke="#ffffff" strokeWidth="0.9" opacity="0.22" />
        <line x1="256" y1="100" x2="404" y2="100" stroke="#ffffff" strokeWidth="0.6" opacity="0.16" />
        <circle cx="348" cy="100" r="3" fill="#ffffff" opacity="0.55" />
      </svg>
    );
  }

  // Auto-scene: dawn / daylight / dusk
  if (effective === 'dusk') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-85">
        <circle cx="316" cy="118" r="52" fill="var(--wb-hero-accent)" opacity="0.8" />
        <circle cx="316" cy="118" r="34" fill="#e6a06e" opacity="0.38" />
        <path d="M90 200 Q210 112 340 144 T420 132 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.6" />
        <path d="M170 200 Q280 138 420 164 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.9" />
        <path d="M236 74 q6 -5 12 0 q6 -5 12 0" fill="none" stroke="var(--wb-hero-muted)" strokeWidth="1.2" opacity="0.45" />
      </svg>
    );
  }

  if (effective === 'dawn') {
    return (
      <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-85">
        <circle cx="324" cy="78" r="46" fill="var(--wb-hero-accent)" opacity="0.7" />
        <ellipse cx="264" cy="64" rx="44" ry="12" fill="#ffffff" opacity="0.45" className="wb-art-float" />
        <path d="M95 200 Q215 116 335 148 T420 136 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.42" />
        <path d="M180 200 Q295 140 420 166 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.7" />
      </svg>
    );
  }

  // daylight default
  return (
    <svg aria-hidden="true" viewBox="0 0 420 200" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-80">
      <circle cx="328" cy="62" r="42" fill="var(--wb-hero-accent)" opacity="0.75" />
      <ellipse cx="252" cy="54" rx="38" ry="10" fill="#ffffff" opacity="0.5" className="wb-art-float" />
      <path d="M105 200 Q220 116 330 148 T420 132 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.45" />
      <path d="M185 200 Q295 138 420 162 L420 200 Z" fill="var(--wb-hero-accent)" opacity="0.8" />
    </svg>
  );
}

/** Delicate top-right bookmark ribbon inside reading surfaces (hidden when data-texture="off"). */
export function ReadingBookmarkRibbon() {
  return <div className="wb-reading-ribbon" aria-hidden="true" />;
}

/** Subtle horizontal ornament divider with the active theme's typographic glyph. */
export function ThemeOrnamentDivider({ preset }: { preset: ThemePreset }) {
  const meta = getThemeMeta(preset);
  return (
    <div className="wb-ornament-divider my-6" aria-hidden="true">
      <span>{meta.ornamentGlyph}</span>
    </div>
  );
}

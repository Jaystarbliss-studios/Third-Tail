/**
 * Fixed full-viewport atmospheric background blending milky cream (#FAF8FA / #FFFFFF)
 * with soft strawberry pink (#FDE4EC / #F8C8DC) and delicate lavender (#EDE6FA / #C4B5FD).
 * Uses soft multi-stop radial gradients and silky SVG waves with zero expensive CSS blur filters
 * so active 1080p HLS video playback stays silky-smooth.
 */
export function MilkyBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#FAF8FA]"
    >
      {/* Luminous perimeter wash echoing the milky strawberry-pink & lavender reference */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            'radial-gradient(ellipse 68% 68% at 4% 26%, rgba(248, 200, 220, 0.72) 0%, rgba(253, 228, 236, 0.42) 38%, rgba(250, 248, 250, 0) 72%)',
            'radial-gradient(ellipse 66% 72% at 96% 20%, rgba(196, 181, 253, 0.62) 0%, rgba(237, 230, 250, 0.42) 40%, rgba(250, 248, 250, 0) 74%)',
            'radial-gradient(ellipse 64% 62% at 14% 92%, rgba(248, 200, 220, 0.56) 0%, rgba(253, 228, 236, 0.28) 42%, rgba(250, 248, 250, 0) 72%)',
            'radial-gradient(ellipse 66% 62% at 88% 88%, rgba(196, 181, 253, 0.52) 0%, rgba(237, 230, 250, 0.30) 44%, rgba(250, 248, 250, 0) 74%)',
            'radial-gradient(ellipse 75% 65% at 50% 42%, rgba(255, 255, 255, 0.92) 0%, rgba(250, 248, 250, 0.55) 60%, rgba(250, 248, 250, 0) 100%)',
          ].join(', '),
        }}
      />

      {/* Slow drifting milky strawberry-cream veil (compositor-only transform, no filter blur) */}
      <div
        className="animate-milky-a absolute -left-[12%] top-[4%] h-[82vh] w-[62vw]"
        style={{
          background:
            'radial-gradient(ellipse 60% 56% at 44% 46%, rgba(248, 200, 220, 0.44) 0%, rgba(253, 228, 236, 0.22) 44%, rgba(255, 255, 255, 0) 74%)',
        }}
      />

      {/* Slow drifting lavender-milk veil */}
      <div
        className="animate-milky-b absolute -right-[10%] -top-[6%] h-[84vh] w-[62vw]"
        style={{
          background:
            'radial-gradient(ellipse 58% 56% at 56% 42%, rgba(196, 181, 253, 0.42) 0%, rgba(237, 230, 250, 0.24) 46%, rgba(255, 255, 255, 0) 74%)',
        }}
      />

      {/* Lightweight flowing SVG silk waves */}
      <svg
        className="animate-milky-wave absolute -left-[5%] top-0 h-full w-[110%] opacity-75"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="third-tail-wave-1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F8C8DC" stopOpacity="0.34" />
            <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#C4B5FD" stopOpacity="0.34" />
          </linearGradient>
          <linearGradient id="third-tail-wave-2" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#EDE6FA" stopOpacity="0.52" />
            <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#FDE4EC" stopOpacity="0.5" />
          </linearGradient>
        </defs>
        <path
          d="M-80 230 C 260 130, 540 360, 880 245 C 1150 155, 1320 265, 1540 185 L 1540 960 L -80 960 Z"
          fill="url(#third-tail-wave-1)"
        />
        <path
          d="M-80 540 C 240 440, 560 645, 940 505 C 1200 415, 1360 500, 1540 435 L 1540 960 L -80 960 Z"
          fill="url(#third-tail-wave-2)"
        />
      </svg>
    </div>
  );
}

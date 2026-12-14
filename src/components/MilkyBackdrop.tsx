/**
 * Fixed full-viewport cinematic dark atmospheric backdrop (#0B0B0F obsidian canvas
 * with ultra-subtle charcoal radial depth and zero heavy blur filters so active
 * 1080p HLS video playback stays silky-smooth).
 * Preserves the MilkyBackdrop component export so application architecture stays untouched.
 */
export function MilkyBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0B0B0F]"
    >
      {/* Subtle architectural vignette & deep charcoal atmospheric gradients */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            'radial-gradient(ellipse 70% 55% at 80% 10%, rgba(213, 29, 69, 0.06) 0%, rgba(16, 16, 20, 0) 64%)',
            'radial-gradient(ellipse 65% 60% at 15% 28%, rgba(39, 39, 52, 0.24) 0%, rgba(11, 11, 15, 0) 70%)',
            'radial-gradient(ellipse 80% 60% at 50% 100%, rgba(23, 23, 30, 0.45) 0%, rgba(11, 11, 15, 0) 75%)',
          ].join(', '),
        }}
      />

      {/* Slow drifting ultra-subtle charcoal veil */}
      <div
        className="animate-cinema-a absolute -left-[10%] top-[8%] h-[70vh] w-[58vw]"
        style={{
          background:
            'radial-gradient(ellipse 56% 52% at 45% 45%, rgba(41, 41, 54, 0.16) 0%, rgba(11, 11, 15, 0) 72%)',
        }}
      />

      <div
        className="animate-cinema-b absolute -right-[8%] bottom-[4%] h-[68vh] w-[56vw]"
        style={{
          background:
            'radial-gradient(ellipse 58% 54% at 55% 55%, rgba(213, 29, 69, 0.04) 0%, rgba(11, 11, 15, 0) 72%)',
        }}
      />
    </div>
  );
}

import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';

export function SpatialBackdrop() {
  const prefersReducedMotion = useReducedMotion();
  const { scrollY } = useScroll();

  // Subtle slow ambient parallax layers (static when reduced motion is preferred)
  const crimsonY = useTransform(scrollY, [0, 1400], [0, -110]);
  const emeraldY = useTransform(scrollY, [0, 1400], [0, -165]);
  const cyanY = useTransform(scrollY, [0, 1400], [0, -75]);
  const gridY = useTransform(scrollY, [0, 1400], [0, -48]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#05070e]"
    >
      {/* Deep space base vignette */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 100% 60% at 50% -10%, rgba(19, 27, 48, 0.72), transparent 70%)',
        }}
      />

      {/* Ambient Nebula 1 — Crimson Studio Glow */}
      <motion.div
        style={{ y: prefersReducedMotion ? 0 : crimsonY }}
        className="absolute -left-[12%] -top-[18%] h-[580px] w-[680px] rounded-full opacity-90"
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(255, 59, 92, 0.14) 0%, rgba(244, 63, 94, 0.05) 42%, transparent 72%)',
          }}
        />
      </motion.div>

      {/* Ambient Nebula 2 — Myanmar Emerald Glow */}
      <motion.div
        style={{ y: prefersReducedMotion ? 0 : emeraldY }}
        className="absolute -right-[10%] top-[6%] h-[540px] w-[620px] rounded-full opacity-90"
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(16, 185, 129, 0.12) 0%, rgba(20, 184, 166, 0.04) 44%, transparent 72%)',
          }}
        />
      </motion.div>

      {/* Ambient Nebula 3 — Deep Orbit Cyan Glow */}
      <motion.div
        style={{ y: prefersReducedMotion ? 0 : cyanY }}
        className="absolute bottom-[-22%] left-[22%] h-[520px] w-[760px] rounded-full opacity-80"
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(56, 189, 248, 0.09) 0%, rgba(99, 102, 241, 0.04) 45%, transparent 72%)',
          }}
        />
      </motion.div>

      {/* Perspective Spatial Grid Plane */}
      <motion.div
        style={{
          y: prefersReducedMotion ? 0 : gridY,
          perspective: '900px',
        }}
        className="absolute inset-x-[-10%] top-[-6%] h-[760px] opacity-55"
      >
        <div
          className="spatial-grid-plane h-full w-full"
          style={{
            transform: 'rotateX(58deg) translateY(-80px) scale(1.25)',
            transformOrigin: '50% 0%',
          }}
        />
      </motion.div>

      {/* Subtle horizon hairline */}
      <div
        className="absolute inset-x-0 top-0 h-px"
        style={{
          background:
            'linear-gradient(90deg, transparent 5%, rgba(255, 59, 92, 0.35) 35%, rgba(16, 185, 129, 0.35) 65%, transparent 95%)',
        }}
      />
    </div>
  );
}

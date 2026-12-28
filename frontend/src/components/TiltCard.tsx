import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';

interface TiltCardProps {
  children: ReactNode;
  className?: string;
  maxTiltDeg?: number;
  glare?: boolean;
  disabled?: boolean;
}

export function TiltCard({
  children,
  className = '',
  maxTiltDeg = 3.6,
  glare = true,
  disabled = false,
}: TiltCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [hovering, setHovering] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 20 });

  const tiltActive = !disabled && !prefersReducedMotion;

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!tiltActive || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;

    const clampedTilt = Math.min(4, Math.max(0.5, maxTiltDeg));
    const ry = (px - 0.5) * 2 * clampedTilt;
    const rx = (0.5 - py) * 2 * clampedTilt;

    setTilt({
      rx,
      ry,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
    });
  };

  const handleMouseEnter = () => {
    if (!tiltActive) return;
    setHovering(true);
  };

  const handleMouseLeave = () => {
    setHovering(false);
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 20 });
  };

  return (
    <div
      className="perspective-stage"
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div
        ref={cardRef}
        className={`relative transition-transform duration-200 ease-out ${className}`}
        style={{
          transform:
            tiltActive && hovering
              ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translateZ(6px)`
              : 'rotateX(0deg) rotateY(0deg) translateZ(0px)',
          willChange: hovering && tiltActive ? 'transform' : 'auto',
          transformStyle: 'preserve-3d',
        }}
      >
        {glare && tiltActive && hovering && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 rounded-[inherit] opacity-80 transition-opacity duration-200"
            style={{
              background: `radial-gradient(320px circle at ${tilt.gx}% ${tilt.gy}%, rgba(255, 255, 255, 0.09), transparent 65%)`,
            }}
          />
        )}
        {children}
      </div>
    </div>
  );
}

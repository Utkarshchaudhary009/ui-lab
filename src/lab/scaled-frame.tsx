import { useEffect, useRef, useState } from "react";
import { embedHash } from "./route";

const FRAME_WIDTH = 1280;
const FRAME_HEIGHT = 800;

export function ScaledPreview({ id }: { id: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }
    const update = () => {
      if (element.clientWidth > 0) {
        setScale(element.clientWidth / FRAME_WIDTH);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative aspect-[16/10] w-full overflow-hidden bg-white"
    >
      {!loaded ? (
        <div
          className="absolute inset-0 animate-pulse bg-slate-100 motion-reduce:animate-none"
          aria-hidden="true"
        />
      ) : null}
      <iframe
        title={`Thumbnail of ${id}`}
        src={embedHash(id)}
        tabIndex={-1}
        aria-hidden="true"
        loading="lazy"
        onLoad={() => setLoaded(true)}
        className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white"
        style={{
          width: FRAME_WIDTH,
          height: FRAME_HEIGHT,
          transform: `scale(${scale})`,
        }}
      />
    </div>
  );
}

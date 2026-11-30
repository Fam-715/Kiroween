import { useEffect, useState } from "react";

/** Tracks window.innerHeight in px. Without a window it reports a tall viewport. */
export function useViewportHeight(): number {
  const read = () => (typeof window !== "undefined" ? window.innerHeight : 1000);
  const [height, setHeight] = useState<number>(read);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setHeight(window.innerHeight);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return height;
}

import type { ReactNode, SVGProps } from "react";

type GlyphProps = Omit<SVGProps<SVGSVGElement>, "children">;

function Glyph({ children, ...props }: GlyphProps & { children: ReactNode }) {
  return <svg {...props} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter">{children}</svg>;
}

export function SearchIcon(props: GlyphProps) {
  return <Glyph {...props}><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" /></Glyph>;
}

export function XIcon(props: GlyphProps) {
  return <Glyph {...props}><path d="m6 6 12 12M18 6 6 18" /></Glyph>;
}

export function ChevronDownIcon(props: GlyphProps) {
  return <Glyph {...props}><path d="m6 9 6 6 6-6" /></Glyph>;
}

export function ChevronUpIcon(props: GlyphProps) {
  return <Glyph {...props}><path d="m6 15 6-6 6 6" /></Glyph>;
}

export function PlusIcon(props: GlyphProps) {
  return <Glyph {...props}><path d="M12 5v14M5 12h14" /></Glyph>;
}

export function WarningIcon(props: GlyphProps) {
  return <Glyph {...props}><path d="M12 3 2 21h20L12 3zM12 9v5m0 3v1" /></Glyph>;
}

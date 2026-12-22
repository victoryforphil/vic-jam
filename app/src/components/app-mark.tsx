export function AppMark({ surface }: { surface: "light" | "dark" }) {
  return <img src={`/assets/vic-jam-split-${surface}.svg`} width={24} height={24} alt="" draggable={false} />;
}

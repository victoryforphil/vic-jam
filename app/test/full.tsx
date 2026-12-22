// Test entry only. The shipping app has no layout switch or alternate route.
import "../src/components/instrument/styles.css";
import { createRoot } from "react-dom/client";
import { Editor } from "../src/board/editor";

createRoot(document.getElementById("root")!).render(<Editor compact={false} />);

import App from "@/components/App";
import { manifest } from "@/lib/bench";

export const dynamic = "force-dynamic";

export default function Page() {
  const m = manifest();
  return <App version={m.version} docs={m.documents} />;
}

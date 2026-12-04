import { PublicShell } from "./components/PublicShell";
import { PrivacyPolicy } from "./components/PrivacyPolicy";
export function PrivacyDocument() {
  return (
    <PublicShell privacyPage>
      <PrivacyPolicy />
    </PublicShell>
  );
}

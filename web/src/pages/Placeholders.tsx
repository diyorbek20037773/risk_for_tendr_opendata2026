import { ButtonLink, EmptyState, GlassCard } from "../components/ui";
import { tr } from "../lib/i18n";

/* ---------------- 404 ---------------- */
export function NotFound() {
  return (
    <GlassCard className="mx-auto mt-6 max-w-lg">
      <EmptyState title={tr("Sahifa topilmadi")} hint={tr("Manzil noto‘g‘ri yoki sahifa ko‘chirilgan.")} action={<ButtonLink to="/">{tr("Bosh sahifaga")}</ButtonLink>} />
    </GlassCard>
  );
}

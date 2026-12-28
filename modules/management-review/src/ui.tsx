import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import { Button, Card, formatDate, useCan, useMutateOp, useOp } from "@fathom/ui";

interface Input {
  key: string;
  title: string;
  items: { label: string; value?: string | number }[];
}

export function ReviewInputs({ inputs }: { inputs: Input[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {inputs.map((i) => (
        <div key={i.key + i.title} className="rounded-md border border-line p-3">
          <h4 className="text-sm font-semibold">{i.title}</h4>
          <dl className="mt-1 text-sm">
            {i.items.map((it) => (
              <div
                key={it.label}
                className="flex justify-between gap-2 border-b border-line/60 py-0.5 last:border-0"
              >
                <dt className="text-ink-muted">{it.label}</dt>
                <dd className="tabular-nums">{it.value ?? ""}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

function Inputs({ id, row }: { id: string; row: Record<string, unknown> }) {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const capture = useMutateOp("management_review.captureInputs");
  const live = useOp<Input[]>("managementReview.inputs", {}, { enabled: !row.inputs });
  const inputs = (row.inputs as Input[] | null) ?? live.data ?? [];
  return (
    <Card
      title={t("mr.inputs")}
      actions={
        can("management_review.write") && (
          <Button size="sm" onClick={() => capture.mutate({ id })}>
            {row.inputs ? t("mr.recapture") : t("mr.capture")}
          </Button>
        )
      }
    >
      <p className="mb-3 text-xs text-ink-muted">
        {row.inputs_at ? t("mr.captured", { date: formatDate(row.inputs_at, i18n.language) }) : t("mr.live")}
      </p>
      <ReviewInputs inputs={inputs} />
    </Card>
  );
}

export const managementReviewUi: ModuleUi = {
  moduleId: "management-review",
  nav: [{ to: "/management-review", label: "nav.managementReview", icon: "◎", group: "assurance" }],
  entityPages: ["management_review"],
  entityExtras: { management_review: ({ id, row }) => <Inputs id={id} row={row} /> },
};
export default managementReviewUi;

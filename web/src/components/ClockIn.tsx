import { Fingerprint, MapPin } from "lucide-react";
import { api, type CommunityMe } from "../lib/api";
import { askFingerprint } from "../lib/fingerprint";
import { useApi, useMut } from "../lib/hooks";
import { locate } from "../lib/locate";
import { MySanction } from "./MySanction";
import { Button, Card, ErrorBox } from "./ui";

type Mine = { time: string | null; status: string | null; late: number; workStart: string; fingerprint: boolean };

/** An instructor's reporting for the day, and any warnings or invitations they have. */
export function ClockIn() {
  const { data } = useApi<Mine>(["clock-in"], "/clock-in");
  const me = useApi<CommunityMe>(["community-me"], "/community/me");
  const clock = useMut(async () => {
    // First, while the tap still counts: iPhones refuse to ask later.
    const fingerprint = data?.fingerprint ? await askFingerprint("/clock-in/fingerprint-options") : undefined;
    const { latitude: lat, longitude: lng, accuracy } = await locate();
    return api("/clock-in", { body: { lat, lng, accuracy, fingerprint } });
  }, [["clock-in"], ["community-me"]]);
  if (!data) return null;
  return (
    <div className="mt-6 space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0 flex-1 basis-60 text-sm">
          <h2 className="text-base font-semibold text-slate-900">{data.time ? `You clocked in at ${data.time}` : "Clock in for today"}</h2>
          <p className="mt-1 text-slate-600">
            {data.time ? (data.status === "LATE" ? "This counts as late." : "Have a good day.") : `On weekdays you are late from ${data.workStart}. Your location is saved once, when you press the button.`}
            {data.late > 0 && ` Late days this month: ${data.late}.`}
          </p>
        </div>
        {!data.time && (
          <Button loading={clock.isPending} onClick={() => clock.mutate()}>
            {data.fingerprint ? <Fingerprint className="h-4 w-4" /> : <MapPin className="h-4 w-4" />} Clock in
          </Button>
        )}
        {clock.error && (
          <div className="basis-full">
            <ErrorBox error={clock.error} />
            <p className="mt-2 text-sm text-slate-600">Still stuck? Ask an administrator to mark you for today.</p>
          </div>
        )}
      </Card>
      {me.data?.sanctions.map((s) => <MySanction key={s.id} s={s} />)}
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import { alertsOn, alertsSupported, needsHomeScreen, turnAlertsOff, turnAlertsOn } from "../lib/alerts";
import { useApi, useMut } from "../lib/hooks";
import { Button, ErrorBox } from "./ui";

/** Turns alerts (messages, posts, classes, clock-in) on or off for this phone or computer. */
export function Alerts() {
  const { data } = useApi<{ key: string | null }>(["alerts-key"], "/alerts");
  const on = useQuery({ queryKey: ["alerts-on"], queryFn: alertsOn, enabled: alertsSupported && !!data?.key });
  const toggle = useMut(() => (on.data ? turnAlertsOff() : turnAlertsOn(data!.key!)), [["alerts-on"]]);
  if (!data?.key) return null;
  if (needsHomeScreen) return <p className="max-w-xs text-sm text-slate-600">For alerts on an iPhone, tap Share, then Add to Home Screen, and open BeSTEM from there.</p>;
  if (!alertsSupported) return null;
  return (
    <div className="max-w-xs space-y-2">
      <Button variant="secondary" loading={toggle.isPending || on.isLoading} onClick={() => toggle.mutate()}>
        {on.data ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />} {on.data ? "Turn alerts off" : "Turn alerts on"}
      </Button>
      <ErrorBox error={toggle.error} />
    </div>
  );
}

import { useAuth } from "../lib/auth";
import { Card, PageHeader } from "../components/ui";

const TOPICS: { title: string; text: string; adminOnly?: boolean }[] = [
  { title: "Timetable", text: "Only admins create or change the timetable. Instructors see their own sessions, take attendance and write reports." },
  { title: "Session reports", text: "Send a report within 48 hours of the session ending. After that it counts as late." },
  { title: "Results", text: "Publish results at least one week before the term ends." },
  { title: "Ending a term", text: "A term cannot end, and the next cannot start, while there is an open dispute or appeal, an attendance penalty, a missing report or an unpublished result. The Terms page lists each one. An admin can override by writing a reason, which is saved on the term.", adminOnly: true },
  { title: "Instructor leaderboard", text: "Open Leaderboard, pick the dates, and tap a heading to sort. Schools, hours, activity and job quality stand side by side with no overall score. Excel downloads a spreadsheet; PDF opens the print window, where you choose Save as PDF.", adminOnly: true },
  { title: "Alerts", text: "Admins are told about missed clock-ins, late reports and overdue results by email and by phone alert. Turn alerts on for your phone in your account.", adminOnly: true },
  { title: "Monthly report", text: "Early each month, admins get last month's instructor figures by email.", adminOnly: true },
  { title: "Backup", text: "Open Backup to download the records. To restore, choose the file, type RESTORE and confirm. Restoring puts records back but deletes nothing.", adminOnly: true },
];

export default function HelpPage() {
  const { isAdmin } = useAuth();
  return (
    <>
      <PageHeader title="Help" subtitle="How the newest features work." />
      <div className="space-y-3">
        {TOPICS.filter((t) => isAdmin || !t.adminOnly).map((t) => (
          <Card key={t.title} className="p-5">
            <h2 className="mb-1 font-semibold text-slate-900">{t.title}</h2>
            <p className="text-sm text-slate-600">{t.text}</p>
          </Card>
        ))}
      </div>
    </>
  );
}

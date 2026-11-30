import { redirect } from "next/navigation";

/** Settings > Text auto-replies became Settings > Automatic Replies (texts and emails, Nov 30, 2026). */
export default function TextRepliesPage() {
  redirect("/admin/owner-settings/auto-replies");
}

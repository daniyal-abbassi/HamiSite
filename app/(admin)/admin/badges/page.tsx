import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { BadgesAdminClient } from "@/components/admin/sections/BadgesAdminClient";

export default function AdminBadgesPage() {
  return (
    <>
      <AdminPageHeader
        index="۰۱۱"
        eyebrow="پنل مدیریت"
        title="برچسب‌ها."
        description="برچسب‌هایی مانند «جدید» یا «حراج» بسازید و روی بنرها، بخش‌ها و محصولات بگذارید."
      />
      <BadgesAdminClient />
    </>
  );
}

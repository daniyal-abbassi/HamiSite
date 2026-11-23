import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { SectionsAdminClient } from "@/components/admin/sections/SectionsAdminClient";

export default function AdminSectionsPage() {
  return (
    <>
      <AdminPageHeader
        index="۰۱۰"
        eyebrow="پنل مدیریت"
        title="بخش‌های سایت."
        description="بخش‌های صفحهٔ اصلی را بچینید، پنهان یا حذف کنید و بنر بسازید. تا «انتشار» نزنید، مشتری‌ها نسخهٔ قبلی را می‌بینند."
      />
      <SectionsAdminClient />
    </>
  );
}

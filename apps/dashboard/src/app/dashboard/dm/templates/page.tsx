import { ComingSoon } from '@/components/efferd/SectionScaffold';
import { FileText } from 'lucide-react';

export default function DmTemplatesPage() {
  return (
    <ComingSoon
      title="Message Templates"
      description="Reusable DM templates with variables for fast, consistent outreach."
      icon={FileText}
    />
  );
}

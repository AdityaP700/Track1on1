import { ComingSoon } from '@/components/efferd/SectionScaffold';
import { Workflow } from 'lucide-react';

export default function DmSequencesPage() {
  return (
    <ComingSoon
      title="Follow-Up Sequences"
      description="Multi-step drip messages with timed steps and automatic enrollment."
      icon={Workflow}
    />
  );
}

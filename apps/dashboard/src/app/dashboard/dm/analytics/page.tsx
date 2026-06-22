import { ComingSoon } from '@/components/efferd/SectionScaffold';
import { LineChart } from 'lucide-react';

export default function DmAnalyticsPage() {
  return (
    <ComingSoon
      title="DM Analytics"
      description="Send → reply → click → revenue performance across DM campaigns."
      icon={LineChart}
    />
  );
}

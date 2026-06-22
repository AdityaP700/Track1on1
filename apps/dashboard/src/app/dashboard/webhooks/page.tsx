import { ComingSoon } from '@/components/efferd/SectionScaffold';
import { Webhook } from 'lucide-react';

export default function WebhooksPage() {
  return (
    <ComingSoon
      title="API & Webhooks"
      description="Inspect inbound webhook events, replay deliveries, and manage API access."
      icon={Webhook}
    />
  );
}

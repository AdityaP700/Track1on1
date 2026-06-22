'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CheckCircle2, ChevronRight, Code2, Link2, Plug, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const STORAGE_KEY = 't1o1_onboarding_dismissed';

const steps = [
  {
    title: 'Connect a revenue source',
    detail: 'Start with Stripe OAuth or webhook so purchases can report email and revenue.',
    href: '/dashboard/integrations',
    icon: <Plug size={15} />,
  },
  {
    title: 'Install the site script',
    detail: 'Add the script to GHL, Kajabi, ClickFunnels, Teachable, Thinkific, or Framer.',
    href: '/dashboard/integrations',
    icon: <Code2 size={15} />,
  },
  {
    title: 'Create your first SmartLink',
    detail: 'Put the SmartLink in a YouTube description, Instagram bio, or X post.',
    href: '/dashboard/youtube',
    icon: <Link2 size={15} />,
  },
];

export function OnboardingChecklist() {
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(STORAGE_KEY) === 'true';
  });

  const dismiss = () => {
    window.localStorage.setItem(STORAGE_KEY, 'true');
    setDismissed(true);
  };

  if (dismissed) return null;

  return (
    <Card className="mb-6 overflow-hidden border border-[var(--border)] bg-[var(--card)] shadow-sm">
      <CardContent className="p-0">
        <div className="flex flex-col gap-4 border-b border-[var(--border)] bg-[var(--background)]/60 p-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                First setup
              </Badge>
              <span className="text-xs font-semibold text-[var(--foreground)]/50">Revenue attribution pipeline</span>
            </div>
            <h2 className="text-lg font-black tracking-tight text-[var(--foreground)]">Get Track 1ON1 ready to attribute sales</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--foreground)]/60">
              SmartLinks stamp visitors, the site script carries the ID, webhooks report purchases, and attribution connects revenue back to content.
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={dismiss} aria-label="Dismiss onboarding">
            <X size={14} />
          </Button>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[var(--border)] md:grid-cols-3 md:divide-x md:divide-y-0">
          {steps.map((step, index) => (
            <Link key={step.title} href={step.href} className="group block p-4 transition-colors hover:bg-[var(--sidebar-accent)]/35">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--primary)]">
                  {step.icon}
                </div>
                <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/40">
                  Step {index + 1}
                  <ChevronRight size={12} className="transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[var(--foreground)]/25" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--foreground)]">{step.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--foreground)]/55">{step.detail}</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

import 'dotenv/config';
import { prisma } from 'track1on1-db';
import { getDailyClickEvents, getWorkspaceCountryBreakdown } from 'track1on1-clickhouse';
import { getAttributionTimeseries } from './services/attribution-timeseries.js';
(async () => {
  const ws = await prisma.workspace.findUnique({ where: { slug: 'smoky-qqozul' } });
  if (!ws) return console.log('no ws');
  const clickEvents: any[] = [];
  for (const row of (await getDailyClickEvents(ws.id, 180)) ?? []) {
    const d = new Date(row.date);
    for (let i=0;i<(row.deeplink_clicks??0);i++) clickEvents.push({ occurredAt: d, isDeeplink: true });
    for (let i=0;i<(row.non_deeplink_clicks??0);i++) clickEvents.push({ occurredAt: d, isDeeplink: false });
  }
  const rows = await getWorkspaceCountryBreakdown(ws.id, 180);
  const countries = rows.map((r:any)=>({country:r.country,clicks:Number(r.clicks),uniqueVisitors:Number(r.unique_visitors),conversions:Number(r.conversions),revenue:Number(r.revenue)}));
  const data = await getAttributionTimeseries(ws.id, { rangeDays: 180, attributionMode: 'lastTouch', clickEvents, countries });
  const t = data.totals;
  const base = Math.max(1, t.deeplinkClicks);
  console.log('TOTALS deeplinkClicks=%d forms=%d bookings=%d purchases=%d cash=$%s convRate=%s%%', t.deeplinkClicks, t.forms, t.bookings, t.purchases, Math.round(t.cashCollected).toLocaleString(), t.conversionRate);
  console.log('FUNNEL: LinkClicks %d (100%%) -> Forms %d (%d%%) -> Booked %d (%d%%) -> Cash %d (%d%%)',
    t.deeplinkClicks, t.forms, Math.round(t.forms/base*100), t.bookings, Math.round(t.bookings/base*100), t.purchases, Math.round(t.purchases/base*100));
  console.log('trafficSources:', data.trafficSources.slice(0,4).map((s:any)=>`${s.label}:${s.percent}%`).join(' '));
  await prisma.$disconnect();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

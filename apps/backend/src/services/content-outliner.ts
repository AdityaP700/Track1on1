import config from '../config.js';

/**
 * Content Outliner — generates a ready-made post/video outline for a topic.
 * Uses OpenAI when OPENAI_API_KEY is set; otherwise falls back to a
 * deterministic template so the feature still works offline / unconfigured.
 */
export interface ContentOutlineResult {
  hook: string;
  sections: Array<{ heading: string; points: string[] }>;
  cta: string;
  model: string;
}

const PLATFORM_HINT: Record<string, string> = {
  YOUTUBE: 'a long-form YouTube video script',
  INSTAGRAM: 'a short Instagram Reel / caption',
  TWITTER: 'an X/Twitter thread',
  REDDIT: 'a Reddit post that respects subreddit norms',
  LINKEDIN: 'a LinkedIn post',
  TIKTOK: 'a TikTok short script',
};

export async function generateOutline(input: {
  topic: string;
  platform?: string | null;
}): Promise<ContentOutlineResult> {
  const platformHint = input.platform ? PLATFORM_HINT[input.platform] ?? 'a social post' : 'a social post';

  if (config.OPENAI_API_KEY) {
    try {
      return await generateWithOpenAI(input.topic, platformHint);
    } catch (error) {
      console.error('Content outliner OpenAI call failed, using template fallback:', error);
    }
  }
  return templateOutline(input.topic, platformHint);
}

async function generateWithOpenAI(topic: string, platformHint: string): Promise<ContentOutlineResult> {
  const model = config.BUYER_DETECTION_AI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are a direct-response content strategist. Return ONLY JSON matching: ' +
            '{ "hook": string, "sections": [{ "heading": string, "points": string[] }], "cta": string }. ' +
            'The CTA should drive viewers to a trackable link.',
        },
        { role: 'user', content: `Write an outline for ${platformHint} about: "${topic}".` },
      ],
    }),
  });

  if (!res.ok) throw new Error(`OpenAI ${res.status}`);
  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenAI returned no content');

  const parsed = JSON.parse(content) as Partial<ContentOutlineResult>;
  return {
    hook: parsed.hook ?? `Why ${topic} matters right now`,
    sections: Array.isArray(parsed.sections) ? parsed.sections : templateOutline(topic, platformHint).sections,
    cta: parsed.cta ?? 'Grab the full guide — link in the description.',
    model,
  };
}

function templateOutline(topic: string, platformHint: string): ContentOutlineResult {
  return {
    hook: `The one thing about ${topic} nobody tells you`,
    sections: [
      { heading: 'Hook & promise', points: [`Open with a bold claim about ${topic}`, 'State the outcome the viewer gets'] },
      { heading: 'Problem', points: ['Name the pain', 'Why common advice fails'] },
      { heading: 'Solution / steps', points: ['Step 1', 'Step 2', 'Step 3'] },
      { heading: 'Proof', points: ['A result or example', 'Address the top objection'] },
    ],
    cta: 'Want the full breakdown? Tap the tracked link to get it.',
    model: `template (${platformHint})`,
  };
}

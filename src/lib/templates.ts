import { addNode, type Applied } from './edits';
import { canManagePeople } from './permissions';
import type { SpaceSnapshot } from './snapshot';

/*
 * Ready-made trees for a new, empty space. Only the coordinator applies one,
 * and only before any team exists, so a template never mixes with a tree
 * someone already built. Everything it adds can be renamed or deleted.
 */

export interface TemplateTeam {
  name: string;
  children?: string[];
}

export interface Template {
  key: TemplateKey;
  label: string;
  description: string;
  teams: TemplateTeam[];
}

export type TemplateKey = 'fest' | 'project';

export const TEMPLATES: Record<TemplateKey, Template> = {
  fest: {
    key: 'fest',
    label: 'College fest',
    description: 'The teams most fests have, from sponsorship and PR to stage, hospitality and security.',
    teams: [
      { name: 'Marketing', children: ['Title sponsorship', 'Co-sponsors', 'In-kind partners'] },
      { name: 'Public Relations', children: ['Campus ambassadors', 'Media partners', 'Social media'] },
      { name: 'Events', children: ['Competitions', 'Workshops', 'Informals'] },
      { name: 'Show Management', children: ['Pronites', 'Stage & sound', 'Artist relations'] },
      { name: 'Hospitality & Transport', children: ['Accommodation', 'Guest pick-ups', 'Food stalls', 'Medical desk'] },
      { name: 'Finance', children: ['Budget & approvals', 'Vendor payments'] },
      { name: 'Creatives & Design', children: ['Posters & print', 'Video'] },
      { name: 'Security & Volunteers', children: ['Gates & passes', 'Volunteer roster'] },
      { name: 'Web & Tech', children: ['Website', 'Registrations'] },
    ],
  },
  project: {
    key: 'project',
    label: 'Group project',
    description: 'A small team with research, writing, slides, the presentation and the admin around it.',
    teams: [{ name: 'Research' }, { name: 'Writing' }, { name: 'Slides & visuals' }, { name: 'Presentation' }, { name: 'Submission & deadlines' }],
  },
};

export const teamCount = (t: Template) => t.teams.length + t.teams.reduce((n, team) => n + (team.children?.length ?? 0), 0);

/** Why a template cannot be applied here, or null when it can. */
export function templateBlocker(s: SpaceSnapshot): string | null {
  if (!canManagePeople(s.me)) return 'Only the coordinator can start from a template.';
  if (s.nodes.length > 0) return 'Templates are for a space with no teams yet.';
  return null;
}

/** The demo's version: the same checks as adding each team by hand. */
export function applyTemplate(s: SpaceSnapshot, key: TemplateKey): Applied {
  const blocker = templateBlocker(s);
  if (blocker) return { ok: false, error: blocker };
  let current = s;
  for (const team of TEMPLATES[key].teams) {
    const top = addNode(current, { name: team.name, parentId: null, headMemberId: null });
    if (!top.ok) return top;
    current = top.snapshot;
    const parentId = current.nodes.at(-1)!.id;
    for (const child of team.children ?? []) {
      const sub = addNode(current, { name: child, parentId, headMemberId: null });
      if (!sub.ok) return sub;
      current = sub.snapshot;
    }
  }
  return { ok: true, snapshot: current };
}

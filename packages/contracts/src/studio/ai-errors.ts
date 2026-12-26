/**
 * What a failed AI run means for the designer (ADR-090): per error kind, whether trying again can
 * help and what to do. The worker stores the kind with the error; screens use this to offer
 * "Try again" only when it makes sense. Kinds are those of `packages/ai` plus the run-level ones.
 */
export type AiErrorCategory =
  /** The provider was busy, slow or unreachable: trying again later usually works. */
  | 'transient'
  /** The account or key: no retry helps until someone fixes it. */
  | 'account'
  /** The request or the model's answer: another try may work, the same may fail again. */
  | 'request'
  /** Refused for safety: change the request. */
  | 'safety'
  /** Stopped by a person, or access ended. */
  | 'stopped'
  /** The worker stopped mid-call: the result is unknown and may have been charged. */
  | 'unknown';

export interface AiErrorPolicy {
  category: AiErrorCategory;
  /** "Try again" is offered. */
  retry: boolean;
  advice: string;
}

const POLICY: Record<string, AiErrorPolicy> = {
  unavailable: {
    category: 'transient',
    retry: true,
    advice: 'The AI service was busy or unreachable. Try again in a minute.',
  },
  rate_limited: {
    category: 'transient',
    retry: true,
    advice: 'Too many requests right now. Try again in a minute.',
  },
  timeout: {
    category: 'transient',
    retry: true,
    advice: 'The AI did not answer in time. Try again, or choose another model in Settings → AI.',
  },
  model_unavailable: {
    category: 'request',
    retry: true,
    advice:
      'The model is retired or not enabled for this key. Choose another model in Settings → AI.',
  },
  invalid_response: {
    category: 'request',
    retry: true,
    advice: 'The AI answered in an unexpected form. Trying again often works.',
  },
  bad_request: {
    category: 'request',
    retry: true,
    advice: 'The AI could not use this request. Simplify the marks or the words and try again.',
  },
  unsupported: {
    category: 'request',
    retry: false,
    advice: 'No connected model can do this. Add a provider key or pick a model in Settings → AI.',
  },
  refused: {
    category: 'safety',
    retry: false,
    advice: 'The AI declined this request. Change the words or the pictures.',
  },
  auth: {
    category: 'account',
    retry: false,
    advice: 'The API key was rejected. Check it in Settings → AI.',
  },
  quota: {
    category: 'account',
    retry: false,
    advice: 'The quota or billing limit of the key is reached.',
  },
  not_configured: {
    category: 'account',
    retry: false,
    advice: 'No AI provider is set up. Add a key in Settings → AI.',
  },
  cancelled: { category: 'stopped', retry: true, advice: 'Stopped. Try again when ready.' },
  authorization_revoked: {
    category: 'stopped',
    retry: false,
    advice: 'The person who asked for this is no longer a member.',
  },
  outcome_unknown: {
    category: 'unknown',
    retry: true,
    advice:
      'The worker stopped while the AI was working, so the result is unknown (it may have been charged). Nothing was re-run by itself — try again if you still want it.',
  },
  abandoned: {
    category: 'transient',
    retry: true,
    advice: 'The worker stopped while working on this. Try again.',
  },
};

const OTHER: AiErrorPolicy = {
  category: 'request',
  retry: true,
  advice: 'Something went wrong. Try again; if it keeps failing, check the AI calls for details.',
};

export function aiErrorPolicy(kind: string | null | undefined): AiErrorPolicy {
  return (kind && POLICY[kind]) || OTHER;
}

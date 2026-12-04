// Used by unit tests only. Studio lists Amazon Route 53, a service without a screen whose issue (77) is not in work.
// The requirement for issue 77 moves the example again, here and in `tests/integration/studio/support/no-screen.ts`.

/** Amazon Route 53: its label (the `h1` of its "no screen yet" page), crumb, route and a path below the route. */
export const NO_SCREEN_SERVICE = {
  label: 'Amazon Route 53',
  crumb: 'Route 53',
  path: '/aws/route53',
  below: '/aws/route53/hosted-zones',
} as const;

/** The sentence of the "no screen yet" page of `NO_SCREEN_SERVICE`. */
export const NO_SCREEN_SENTENCE = `Studio has no screen for ${NO_SCREEN_SERVICE.label} yet.`;

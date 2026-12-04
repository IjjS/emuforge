// The shared example of an AWS service the area has no screen for (test-criteria.md, issue 56, "Existing checks
// rewritten"; requirement R10). A check that needs "a service without a screen" opens this one, never a service
// that has a screen of its own or will get one by an issue in work. Amazon Route 53 is the example (issue 76, which
// gave Amazon Kinesis its screens): Studio lists it (its label, crumb and route in
// `studio/src/providers/aws/services.ts`), it has no screen, and its issue (77) is not in work. The requirement of
// issue 77 moves the example again, here and in the other file.
//
// `studio/src/test/no-screen.ts` holds the same example for the unit tests.

/** Amazon Route 53: its label (the `h1` of its "no screen yet" page), crumb, route and a path below the route. */
export const NO_SCREEN_SERVICE = {
  label: 'Amazon Route 53',
  crumb: 'Route 53',
  path: '/aws/route53',
  below: '/aws/route53/hosted-zones',
} as const;

/** The sentence of the "no screen yet" page of `NO_SCREEN_SERVICE`. */
export const NO_SCREEN_SENTENCE = `Studio has no screen for ${NO_SCREEN_SERVICE.label} yet.`;

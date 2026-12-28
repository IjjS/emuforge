Issue-Id: 905
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|cloudfront-behavior|missing-forwarded-values-without-policy
Issue-Check-Ids:
Issue-Commit: 8e2246b3e37c6cae2a126f992f1d5f360e62136f

# Require forwarded values for a CloudFront behavior without a cache policy

> Identified against commit `8e2246b3e37c6cae2a126f992f1d5f360e62136f`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Studio accepts a CloudFront behavior with Minimum TTL set but neither a cache policy nor forwarded values. The local emulator rejects the request.

## Evidence
Issue 903 final critique round 3, .pm/issue-903/review-final.md, P3 item 4. The emulator probe returned "The parameter ForwardedValues is required." Compare studio/src/providers/aws/area/services/cloudfront/editor/behaviors/validation.ts lines 56–70.

## Steps to Reproduce
1. On emulator 1.0.1414 open /aws/cloudfront/distributions/create. Enter a unique caller reference and a custom origin with domain example.org and ID origin1.
2. Target origin1 in the default behavior, allow HTTP and HTTPS, set Minimum TTL to 0 and leave both cache policy and forwarded values unset. Complete any other required fields.
3. Submit and observe the emulator refusal.

## Expected
- On create and edit, a default or path behavior lacking both settings shows an inline error before a write.
- With no cache policy, valid forwarded values and Minimum TTL allow an otherwise valid submission.

## Out of scope
Cache policy conflicts covered by #903 and unrelated distribution fields.

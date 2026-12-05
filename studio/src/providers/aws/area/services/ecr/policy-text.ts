export const EXAMPLE_REPOSITORY_POLICY = `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "Pull",
      "Effect": "Allow",
      "Principal": "*",
      "Action": [
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer"
      ]
    }
  ]
}`;

export const EXAMPLE_LIFECYCLE_POLICY = `{
  "rules": [
    {
      "rulePriority": 1,
      "description": "untagged",
      "selection": {
        "tagStatus": "untagged",
        "countType": "sinceImagePushed",
        "countUnit": "days",
        "countNumber": 14
      },
      "action": {
        "type": "expire"
      }
    }
  ]
}`;

export function codePointLength(text: string): number {
  return Array.from(text).length;
}

function checkPolicy(text: string, max: number, min = 0): string | undefined {
  if (text.trim() === '') return 'Enter a policy document.';
  const length = codePointLength(text);
  if (length < min) return 'The text is shorter than 100 characters.';
  if (length > max) return `The text is longer than ${max.toLocaleString('en-US')} characters.`;
  try {
    const value: unknown = JSON.parse(text);
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) return undefined;
  } catch {
    // Invalid JSON has the same message as a valid JSON value that is not an object.
  }
  return 'The text is not a JSON object.';
}

export function checkRepositoryPolicy(text: string): string | undefined {
  return checkPolicy(text, 10240);
}

export function checkLifecyclePolicy(text: string): string | undefined {
  return checkPolicy(text, 30720, 100);
}

export function layOutLifecyclePolicy(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    return JSON.stringify(value) === text ? JSON.stringify(value, null, 2) : text;
  } catch {
    return text;
  }
}

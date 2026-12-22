import { EnvError, expect, type Ctx } from '../../support/check';
import { deleteFunctionDirect, getFunctionDirect, lambdaDirect, type Direct } from './lambda';
import { seeded } from './lambda-requests';

export interface Fields {
  StatementId: string;
  Principal: string;
  Action: string;
  SourceArn?: string;
  SourceAccount?: string;
  EventSourceToken?: string;
  PrincipalOrgID?: string;
  FunctionUrlAuthType?: 'NONE' | 'AWS_IAM';
  InvokedViaFunctionUrl?: boolean;
}

export interface Statement {
  Sid: string;
  Effect: string;
  Principal: Record<string, string> | string;
  Action: string;
  Resource: string;
  Condition?: Record<string, Record<string, unknown>>;
}

export const account = '123456789012';
export const permission = (StatementId: string, Principal = account): Fields => ({
  StatementId,
  Principal,
  Action: 'lambda:InvokeFunction',
});

function given(answer: Direct, status: number, operation: string): string {
  if ('error' in answer) throw new EnvError(operation + ': ' + answer.error);
  if (answer.status !== status) throw new EnvError(operation + ': ' + answer.status + ' ' + answer.body);
  return answer.body;
}

function body(answer: Direct, status: number): string {
  if ('error' in answer) throw new Error(answer.error);
  expect(answer.status, answer.body).toBe(status);
  return answer.body;
}

export async function policyFixture(ctx: Ctx, tag: string) {
  const { port, prefix, seed } = seeded(ctx, tag);
  const name = prefix + '-fn';
  const fn = await seed.function(name);
  const path = (target: string) => ['2015-03-31', 'functions', target, 'policy'];
  const get = () => lambdaDirect(ctx, port, 'GET', path(name));
  const post = (fields: Fields, RevisionId?: string, target = name) =>
    lambdaDirect(ctx, port, 'POST', path(target), {}, { ...fields, RevisionId });
  const remove = (id: string, RevisionId: string) =>
    lambdaDirect(ctx, port, 'DELETE', [...path(name), id], { RevisionId });

  async function read() {
    const { Policy, RevisionId } = JSON.parse(body(await get(), 200));
    expect(RevisionId).toBeTruthy();
    return { revision: RevisionId as string, statements: JSON.parse(Policy).Statement as Statement[] };
  }

  async function absent() {
    body(await get(), 404);
    expect((await getFunctionDirect(ctx, port, name)).found).toBe(true);
  }

  async function add(fields: Fields) {
    given(await post(fields), 201, 'AddPermission');
    return read();
  }

  // Let Lambda normalize the exact same inputs on a sibling function. Only the target ARN differs.
  async function reference() {
    const sibling = prefix + '-ref';
    await seed.function(sibling);
    return async (fields: Fields): Promise<Statement> => {
      const answer = JSON.parse(given(await post(fields, undefined, sibling), 201, 'AddPermission reference'));
      return { ...JSON.parse(answer.Statement), Resource: fn.FunctionArn };
    };
  }

  async function gone() {
    body(await get(), 404);
    expect(await getFunctionDirect(ctx, port, name)).toMatchObject({ found: false, status: 404 });
  }

  return {
    name,
    prefix,
    read,
    absent,
    post,
    add,
    remove,
    reference,
    gone,
    async erase() {
      given(await deleteFunctionDirect(ctx, port, name), 204, 'DeleteFunction');
      await gone();
    },
    async drop(id: string, revision: string) {
      given(await remove(id, revision), 204, 'RemovePermission');
      await absent();
    },
  };
}

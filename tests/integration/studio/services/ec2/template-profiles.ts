import { directIam } from '../../support/aws-clients-general';
import { child, parseXml } from './ec2';
import type { Resources, Params } from './resources';

export async function iam(r: Resources, action: string, params: Params) {
  const answer = await directIam(r.ctx, r.port, action, params);
  if ('error' in answer) throw new Error(answer.error);
  if (answer.status !== 200) throw new Error(action + ' ' + answer.status);
  return child(parseXml(answer.body), action + 'Result');
}
export async function profile(r: Resources, name: string) {
  const params = { InstanceProfileName: name };
  await iam(r, 'CreateInstanceProfile', params);
  let present = true;
  const dispose = async () => {
    if (present) await iam(r, 'DeleteInstanceProfile', params);
    present = false;
  };
  r.ctx.own({ dispose });
  return dispose;
}

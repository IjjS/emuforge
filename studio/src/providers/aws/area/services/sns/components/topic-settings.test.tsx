import createWrapper, { type ModalWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import * as api from '../api';
import { settingsTabHref } from '../format';
import { TopicPage } from '../pages/topic-page';
import { useTopicType } from '../queries';

vi.mock('../api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../api')>();
  return {
    ...original,
    getTopic: vi.fn(),
    listTopicTags: vi.fn(),
    setTopicSetting: vi.fn(),
    tagTopic: vi.fn(),
    untagTopic: vi.fn(),
  };
});

const ENGINE = 'http://127.0.0.1:8309';
const ARN = 'arn:aws:sns:us-east-1:000000000000:orders';
const POLICY = '{\n  "Statement": []\n}';
const TAGS = [
  { key: 'color', value: 'red' },
  { key: 'keep', value: 'one' },
];
const topic = (displayName = 'Orders', policy = POLICY): api.TopicRead => ({
  found: true,
  topic: { arn: ARN, displayName, policy, fifo: false, contentBasedDeduplication: false },
});

function TestPage() {
  const root = useRef<HTMLDivElement>(null);
  const [flash, show] = useState<FlashResult>();
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <PageFlashContext value={{ show, handOver: () => undefined }}>
          <section aria-label="Page results">
            {flash?.map((item, index) => (
              <div role="status" key={index}>
                <span>{item.header}</span>
                <span>{item.content}</span>
              </div>
            ))}
          </section>
          <TopicPage params={{ arn: ARN }} connection={{ engineOrigin: ENGINE, result: undefined }} />
        </PageFlashContext>
      </AreaRootContext>
    </div>
  );
}

function open(beside?: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[settingsTabHref(ARN)]}>
        <TestPage />
        {beside}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function hold<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function fail(failure: RequestFailure) {
  return new RequestError(failure);
}

function unavailable(operation: string) {
  return fail({ kind: 'not-implemented', operation });
}

function setField(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
}

async function editAttribute(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Edit ${label.toLowerCase()}` }));
  return screen.getByRole('textbox', { name: label });
}

async function editTag() {
  fireEvent.click(await screen.findByRole('button', { name: 'Edit tag color' }));
  return screen.getByRole('textbox', { name: 'Value' });
}

const PAGE = createWrapper(document.body);
const settingsContent = () => PAGE.findTabs()?.findTabContent();
const tagsTable = () => settingsContent()?.findTable();
const tagEmptySlot = () => tagsTable()?.findEmptySlot();
const settingsPanel = () => {
  const content = settingsContent();
  if (!content) {
    throw new Error('Missing Settings content');
  }
  return within(content.getElement());
};
const pageResults = () => within(screen.getByRole('region', { name: 'Page results' }));

function tagCell(key: string) {
  const table = tagsTable();
  return table
    ?.findRows()
    .map((_, index) => table.findBodyCell(index + 1, 1))
    .find((cell) => cell && within(cell.getElement()).queryByText(key));
}

const visibleTagCell = (key: string) =>
  waitFor(() => {
    const cell = tagCell(key);
    if (!cell) {
      throw new Error(`Missing tag cell for ${key}`);
    }
    expect(cell.getElement()).toBeVisible();
    return cell;
  });

function expectSettingsAlert(heading: string, detail: string | RegExp) {
  return waitFor(() => {
    const alert = settingsContent()
      ?.findAllAlerts()
      .find((item) => item.findHeader()?.getElement().textContent.trim() === heading);
    expect(alert?.getElement()).toBeVisible();
    expect(alert?.findHeader()?.getElement()).toBeVisible();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent(heading);
    expect(alert?.findContent().getElement()).toBeVisible();
    expect(alert?.findContent().getElement()).toHaveTextContent(detail);
  });
}

const expectUnavailable = (operation: string) =>
  expectSettingsAlert('Not implemented by the emulator', `The emulator answered 501 Not Implemented for ${operation}.`);

async function openRemove() {
  fireEvent.click(await screen.findByRole('button', { name: 'Remove tag color' }));
  return waitFor(() => {
    const modal = PAGE.findModal();
    if (!modal) {
      throw new Error('Missing the tag removal modal');
    }
    expect(modal.getElement()).toBeVisible();
    expect(modal.findHeader().getElement()).toHaveTextContent('Remove tag');
    return modal;
  });
}

function confirmationInput(modal: ModalWrapper) {
  const input = modal.findContent().findInput()?.findNativeInput().getElement();
  if (!input) {
    throw new Error('Missing tag confirmation input');
  }
  return input;
}

function removalButton(modal: ModalWrapper, label: 'Cancel' | 'Remove') {
  const button = modal.findFooter()?.findAllButtons()[label === 'Cancel' ? 0 : 1]?.getElement();
  if (!button) {
    throw new Error(`Missing removal dialog button ${label}`);
  }
  expect(button).toHaveTextContent(label);
  return button;
}

beforeEach(() => {
  vi.mocked(api.getTopic).mockReset().mockResolvedValue(topic());
  vi.mocked(api.listTopicTags).mockReset().mockResolvedValue(TAGS);
  vi.mocked(api.setTopicSetting).mockReset().mockResolvedValue();
  vi.mocked(api.tagTopic).mockReset().mockResolvedValue();
  vi.mocked(api.untagTopic).mockReset().mockResolvedValue();
});

describe('topic attribute editors', () => {
  it.each([
    { label: 'Display name', value: 'Orders' },
    { label: 'Access policy', value: POLICY },
  ])('cancels $label without writing and shows the original value', async ({ label, value }) => {
    open();
    const field = await editAttribute(label);
    expect(field).toHaveValue(value);
    setField(field, 'Discarded');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox', { name: label })).not.toBeInTheDocument();
    const settings = settingsPanel();
    expect(settings.getByText(value, { normalizer: (text) => text })).toBeVisible();
    expect(settings.getByRole('button', { name: `Edit ${label.toLowerCase()}` })).toHaveFocus();
    expect(api.setTopicSetting).not.toHaveBeenCalled();
  });

  it('shows the rejected policy and allows editing and resubmitting it', async () => {
    vi.mocked(api.setTopicSetting).mockRejectedValueOnce(
      fail({
        kind: 'other',
        operation: 'SetTopicAttributes',
        code: 'InvalidParameter',
        message: 'Invalid parameter: Policy Error: null',
      }),
    );
    open();
    const field = await editAttribute('Access policy');
    expect(field).toHaveAccessibleDescription('Enter the access policy as a JSON document.');
    setField(field, 'invalid');
    save();
    expect(await pageResults().findByText('Save access policy failed')).toBeVisible();
    expect(pageResults().getByText(/Invalid parameter: Policy Error: null/)).toBeVisible();
    await expectSettingsAlert('Save access policy failed', /InvalidParameter.*Invalid parameter: Policy Error: null/);
    expect(field).toHaveValue('invalid');
    expect(screen.queryByText('Access policy saved.')).not.toBeInTheDocument();
    const corrected = '{\n    "Statement": []\n}';
    vi.mocked(api.getTopic).mockResolvedValue(topic('Orders', corrected));
    setField(field, corrected);
    save();
    expect(await screen.findByText('Access policy saved.')).toBeVisible();
    expect(await screen.findByText(corrected, { normalizer: (text) => text })).toBeVisible();
    expect(settingsPanel().getByRole('button', { name: 'Edit access policy' })).toHaveFocus();
    expect(api.setTopicSetting).toHaveBeenLastCalledWith(
      ENGINE,
      ARN,
      { name: 'Policy', value: corrected },
      expect.any(AbortSignal),
    );
  });

  it('sends a pending attribute save only once', async () => {
    const write = hold<undefined>();
    vi.mocked(api.setTopicSetting).mockReturnValueOnce(write.promise);
    open();
    const field = await editAttribute('Display name');
    setField(field, '');
    const form = field.closest('form');
    expect(form).not.toBeNull();
    if (form === null) {
      throw new Error('Expected the display name editor to use a form');
    }
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(api.setTopicSetting).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      ARN,
      { name: 'DisplayName', value: '' },
      expect.any(AbortSignal),
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveAttribute('aria-disabled', 'true');
    await act(async () => {
      write.resolve(undefined);
    });
    expect(await screen.findByText('Display name saved.')).toBeVisible();
  });

  it('shows a SetTopicAttributes 501 and disables edits of both attributes', async () => {
    vi.mocked(api.setTopicSetting).mockRejectedValueOnce(unavailable('SetTopicAttributes'));
    open();
    const field = await editAttribute('Access policy');
    setField(field, 'unsupported');
    save();
    expect(await pageResults().findByText('Not implemented by the emulator')).toBeVisible();
    await expectUnavailable('SetTopicAttributes');
    expect(screen.getByRole('button', { name: 'Edit display name' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit access policy' })).toBeDisabled();
  });
});

function TypeReader() {
  useTopicType(ENGINE, ARN);
  return null;
}

/** Another reader of the same topic, as a subscription's settings are, that reads it once it is asked to. */
function LaterReader() {
  const [reads, setReads] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setReads(true);
        }}
      >
        Read elsewhere
      </button>
      {reads && <TypeReader />}
    </>
  );
}

describe('GetTopicAttributes answered 501 to another reader of the topic (issue 546)', () => {
  const REASON = 'Not implemented by the emulator: GetTopicAttributes.';
  /** The attribute settings by their place in the tab; each case asserts the name of what it finds. */
  const SECTIONS = { 'Display name': 0, 'Access policy': 1, 'Encryption key': 2 } as const;
  type Label = keyof typeof SECTIONS;
  const editOf = (label: Label) => {
    const header = settingsContent()?.findAllContainers()[SECTIONS[label]]?.findHeader()?.findHeader();
    expect(header?.findHeadingText().getElement()).toHaveTextContent(label);
    const edit = header?.findActions()?.findButton();
    expect(edit?.getElement()).toHaveTextContent('Edit');
    return edit;
  };
  const openEditor = async (label: Label) => {
    await waitFor(() => {
      expect(editOf(label)?.isDisabled()).toBe(false);
    });
    editOf(label)?.click();
  };
  const settingsForm = () => settingsContent()?.findForm();
  const editorField = (index: number) => settingsForm()?.findContent()?.findAllFormFields()[index];
  /** The text control of the open editor's field `index`, which has the label `label`. */
  const draftOf = (index: number, label: string) => {
    const formField = editorField(index);
    expect(formField?.findLabel()?.getElement()).toHaveTextContent(label);
    const control = formField?.findControl();
    const native = control?.findTextarea()?.findNativeTextarea() ?? control?.findInput()?.findNativeInput();
    if (!native) {
      throw new Error(`Missing the control of ${label}`);
    }
    return native.getElement();
  };
  const saveButton = () => settingsForm()?.findActions()?.findAllButtons()[1];
  const refuseElsewhere = async () => {
    vi.mocked(api.getTopic).mockRejectedValue(unavailable('GetTopicAttributes'));
    fireEvent.click(screen.getByRole('button', { name: 'Read elsewhere' }));
    await waitFor(() => {
      expect(PAGE.findContentLayout()?.findContent()?.findAlert()?.findContent().getElement()).toHaveTextContent(
        'The emulator answered 501 Not Implemented for GetTopicAttributes.',
      );
    });
  };
  const expectSaveUnavailable = () => {
    const button = saveButton();
    expect(button?.getElement()).toHaveTextContent('Save changes');
    expect(button?.isDisabled()).toBe(true);
    expect(button?.getElement()).toHaveAccessibleDescription(REASON);
    button?.click();
    const form = settingsForm()?.getElement().closest('form');
    if (!form) {
      throw new Error('Missing the editor');
    }
    fireEvent.submit(form);
    expect(api.setTopicSetting).not.toHaveBeenCalled();
  };

  it.each(['Display name', 'Access policy'] as const)(
    '%s being edited → the draft stays and cannot be saved, with the reason; "Cancel" leaves "Edit" unavailable',
    async (label) => {
      open(<LaterReader />);
      await openEditor(label);
      const field = draftOf(0, label);
      setField(field, 'draft');
      await refuseElsewhere();
      expect(draftOf(0, label)).toBe(field);
      expect(field).toHaveAccessibleName(label);
      expect(field).toHaveValue('draft');
      expect(field).toBeEnabled();
      expectSaveUnavailable();
      expect(field).toHaveValue('draft');

      const cancel = settingsForm()?.findActions()?.findAllButtons()[0];
      expect(cancel?.getElement()).toHaveTextContent('Cancel');
      cancel?.click();
      expect(settingsForm()).toBeNull();
      const edit = editOf(label);
      expect(edit?.isDisabled()).toBe(true);
      expect(edit?.getElement()).toHaveAccessibleDescription(REASON);
      expect(edit?.getElement()).toHaveFocus();
      expect(api.getTopic).toHaveBeenCalledTimes(2);
    },
  );

  it('the encryption key being chosen → the choice stays and cannot be saved, with the reason', async () => {
    kms.gate = undefined;
    vi.stubGlobal('fetch', answerKms);
    try {
      open(<LaterReader />);
      await openEditor('Encryption key');
      const select = () => editorField(0)?.findControl()?.findSelect();
      const chosen = () => select()?.findTrigger().getElement();
      select()?.openDropdown();
      await waitFor(() => {
        expect(select()?.findDropdown().findOptionByValue(keyArn('beta'))).not.toBeNull();
      });
      select()?.selectOptionByValue(keyArn('beta'));
      expect(saveButton()?.isDisabled()).toBe(false);
      await refuseElsewhere();
      expect(chosen()).toHaveTextContent('alias/beta');
      expectSaveUnavailable();
      expect(chosen()).toHaveTextContent('alias/beta');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a tag being edited → its draft stays and is saved: the tags are read and written on their own', async () => {
    open(<LaterReader />);
    await waitFor(() => {
      expect(tagsTable()?.findRows()).toHaveLength(TAGS.length);
    });
    const edit = tagsTable()?.findBodyCell(1, 1)?.findButton();
    expect(edit?.getElement()).toHaveAccessibleName('Edit tag color');
    edit?.click();
    setField(draftOf(1, 'Value'), 'blue');
    await refuseElsewhere();
    expect(draftOf(1, 'Value')).toHaveValue('blue');
    expect(saveButton()?.isDisabled()).toBe(false);
    saveButton()?.click();
    await waitFor(() => {
      expect(api.tagTopic).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { key: 'color', value: 'blue' },
        expect.any(AbortSignal),
      );
    });
    await waitFor(() => {
      expect(api.listTopicTags).toHaveBeenCalledTimes(2);
    });
    expect(api.getTopic).toHaveBeenCalledTimes(2);
  });
});

describe('reading topic tags', () => {
  it('shows loading while the tag read is pending', async () => {
    const tags = hold<api.TopicTag[]>();
    vi.mocked(api.listTopicTags).mockReturnValueOnce(tags.promise);
    open();
    await waitFor(() => {
      const loading = tagsTable()?.findLoadingText()?.getElement();
      expect(loading).toBeVisible();
      expect(loading).toHaveTextContent('Loading tags');
    });
    expect(tagEmptySlot()?.getElement().textContent ?? '').not.toContain('No tags');
    await act(async () => {
      tags.resolve(TAGS);
    });
    await visibleTagCell('color');
  });

  it('shows No tags for a successful empty read', async () => {
    vi.mocked(api.listTopicTags).mockResolvedValue([]);
    open();
    await waitFor(() => {
      const empty = tagEmptySlot()?.getElement();
      expect(empty).toBeVisible();
      expect(empty).toHaveTextContent('No tags');
    });
  });

  const readError = fail({
    kind: 'other',
    operation: 'ListTagsForResource',
    code: 'InternalError',
    message: 'Tag store temporarily unavailable',
  });

  it('shows the retryable tag error while topic attributes remain readable', async () => {
    vi.mocked(api.listTopicTags).mockRejectedValueOnce(readError);
    open();
    await waitFor(() => {
      const empty = tagEmptySlot();
      expect(empty?.getElement()).toBeVisible();
      expect(empty?.findStatusIndicator()?.getElement()).toHaveTextContent('could not be read');
      expect(empty?.getElement()).toHaveTextContent('InternalError');
      expect(empty?.getElement()).toHaveTextContent('Tag store temporarily unavailable');
      expect(empty?.findButton()?.getElement()).toBeVisible();
      expect(empty?.findButton()?.getElement()).toHaveTextContent('Retry');
    });
    expect(screen.getByText(POLICY, { normalizer: (text) => text })).toBeVisible();
    expect(settingsPanel().getByText('Orders')).toBeVisible();
    expect(tagEmptySlot()?.getElement().textContent ?? '').not.toContain('No tags');
  });

  it('shows the returned rows after a successful retry', async () => {
    vi.mocked(api.listTopicTags).mockRejectedValueOnce(readError);
    open();
    const retry = await waitFor(() => {
      const button = tagEmptySlot()?.findButton();
      if (!button) {
        throw new Error('Missing the tag read Retry button');
      }
      expect(button.getElement()).toHaveTextContent('Retry');
      return button;
    });
    retry.click();
    expect(within((await visibleTagCell('color')).getElement()).getByText('red')).toBeVisible();
    expect(api.listTopicTags).toHaveBeenCalledTimes(2);
  });

  it('shows a ListTagsForResource 501 and disables tag actions without Retry', async () => {
    vi.mocked(api.listTopicTags).mockRejectedValueOnce(unavailable('ListTagsForResource'));
    open();
    await expectUnavailable('ListTagsForResource');
    expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
    expect(tagEmptySlot()?.getElement().textContent ?? '').not.toContain('No tags');
    expect(tagEmptySlot()?.findButton()).toBeNull();
  });

  it.each([
    {
      failure: { kind: 'access-denied', operation: 'ListTagsForResource', message: 'This topic is restricted' },
      shown: /This topic is restricted/,
      retryable: false,
    },
    {
      failure: { kind: 'engine-did-not-answer', operation: 'ListTagsForResource' },
      shown: /did not answer/,
      retryable: true,
    },
    {
      failure: {
        kind: 'emulator-did-not-answer',
        operation: 'ListTagsForResource',
        message: 'Check that the emulator is running',
      },
      shown: /Check that the emulator is running/,
      retryable: true,
    },
  ] satisfies { failure: RequestFailure; shown: RegExp; retryable: boolean }[])(
    'shows the area recovery state for $failure.kind',
    async ({ failure, shown, retryable }) => {
      vi.mocked(api.listTopicTags).mockRejectedValueOnce(fail(failure));
      open();
      await waitFor(() => {
        const empty = tagEmptySlot();
        expect(empty?.getElement()).toBeVisible();
        expect(empty?.getElement()).toHaveTextContent(shown);
        const retry = empty?.findButton()?.getElement();
        if (retryable) {
          expect(retry).toBeVisible();
          expect(retry).toHaveTextContent('Retry');
        } else {
          expect(retry).toBeUndefined();
        }
      });
    },
  );
});

describe('writing topic tags', () => {
  it('cancels a tag value edit without writing', async () => {
    open();
    const field = await editTag();
    expect(screen.getByRole('textbox', { name: 'Key' })).toHaveAttribute('readonly');
    setField(field, 'blue');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const cell = await visibleTagCell('color');
    expect(within(cell.getElement()).getByText('red')).toBeVisible();
    const edit = cell.findAllButtons()[0]?.getElement();
    expect(edit).toHaveAccessibleName('Edit tag color');
    expect(edit).toHaveFocus();
    expect(api.tagTopic).not.toHaveBeenCalled();
  });

  it('explains existing keys beside Key before submitting an added tag', async () => {
    open();
    await visibleTagCell('color');
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const key = screen.getByRole('textbox', { name: 'Key' });
    setField(key, 'color');
    expect(key).toHaveAccessibleDescription(/Saving an existing key replaces its value.*Use Edit in the existing row/);
    expect(api.tagTopic).not.toHaveBeenCalled();
  });

  it('cancels removal and leaves the row without a write', async () => {
    open();
    const dialog = await openRemove();
    setField(confirmationInput(dialog), 'remove');
    fireEvent.click(removalButton(dialog, 'Cancel'));
    expect(within((await visibleTagCell('color')).getElement()).getByText('red')).toBeVisible();
    expect(api.untagTopic).not.toHaveBeenCalled();
  });

  it('names the selected key and removes only that key after confirmation', async () => {
    open();
    const dialog = await openRemove();
    expect(within(dialog.findContent().getElement()).getByText('color')).toBeVisible();
    const remove = removalButton(dialog, 'Remove');
    expect(remove).toBeDisabled();
    vi.mocked(api.listTopicTags).mockResolvedValue(TAGS.slice(1));
    setField(confirmationInput(dialog), 'remove');
    fireEvent.click(remove);
    expect(api.untagTopic).toHaveBeenCalledExactlyOnceWith(ENGINE, ARN, 'color', expect.any(AbortSignal));
    expect(await screen.findByText('Tag removed.')).toBeVisible();
    await waitFor(() => {
      expect(tagCell('color')).toBeUndefined();
    });
    await visibleTagCell('keep');
  });

  it('keeps the original row and shows a rejected tag write without a success message', async () => {
    vi.mocked(api.tagTopic).mockRejectedValueOnce(
      fail({
        kind: 'other',
        operation: 'TagResource',
        code: 'InvalidParameter',
        message: 'Tag value rejected',
      }),
    );
    open();
    const field = await editTag();
    setField(field, 'blue');
    save();
    expect(await pageResults().findByText(/Tag value rejected/)).toBeVisible();
    await expectSettingsAlert('Save tag failed', /InvalidParameter.*Tag value rejected/);
    expect(field).toHaveValue('blue');
    expect(within((await visibleTagCell('color')).getElement()).getByText('red')).toBeVisible();
    expect(screen.queryByText('Tag saved.')).not.toBeInTheDocument();
  });

  const reorderCases = [
    { action: 'remove', first: 'detail' },
    { action: 'remove', first: 'tags' },
    { action: 'save', first: 'detail' },
    { action: 'save', first: 'tags' },
  ];

  it.each(reorderCases)('retains the $action message when $first returns first', async ({ action, first }) => {
    open();
    await visibleTagCell('color');
    const detail = hold<api.TopicRead>();
    const tags = hold<api.TopicTag[]>();
    vi.mocked(api.getTopic).mockReturnValueOnce(detail.promise);
    vi.mocked(api.listTopicTags).mockReturnValueOnce(tags.promise);
    const adding = action === 'save';
    if (adding) {
      fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
      setField(screen.getByRole('textbox', { name: 'Key' }), 'new-key');
      setField(screen.getByRole('textbox', { name: 'Value' }), 'blue');
      save();
    } else {
      const dialog = await openRemove();
      setField(confirmationInput(dialog), 'remove');
      fireEvent.click(removalButton(dialog, 'Remove'));
    }
    const success = adding ? 'Tag saved.' : 'Tag removed.';
    expect(await screen.findByText(success)).toBeVisible();
    if (adding) {
      expect(screen.getByRole('button', { name: 'Add tag' })).toHaveFocus();
    }
    const finishDetail = async () => {
      await act(async () => {
        detail.resolve(topic('Fresh details'));
      });
      expect(await settingsPanel().findByText('Fresh details')).toBeVisible();
    };
    const finishTags = async () => {
      await act(async () => {
        tags.resolve(adding ? [...TAGS, { key: 'new-key', value: 'blue' }] : TAGS.slice(1));
      });
      if (adding) {
        expect(within((await visibleTagCell('new-key')).getElement()).getByText('blue')).toBeVisible();
      } else {
        await waitFor(() => {
          expect(tagCell('color')).toBeUndefined();
        });
      }
    };
    if (first === 'detail') {
      await finishDetail();
      expect(screen.getByText(success)).toBeVisible();
      await finishTags();
    } else {
      await finishTags();
      expect(screen.getByText(success)).toBeVisible();
      await finishDetail();
    }
    expect(screen.getByText(success)).toBeVisible();
    expect(api.getTopic).toHaveBeenCalledTimes(2);
    expect(api.listTopicTags).toHaveBeenCalledTimes(2);
  });

  it('shows a TagResource 501 and disables adding and editing tags', async () => {
    vi.mocked(api.tagTopic).mockRejectedValueOnce(unavailable('TagResource'));
    open();
    const field = await editTag();
    setField(field, 'blue');
    save();
    expect(await pageResults().findByText('Not implemented by the emulator')).toBeVisible();
    await expectUnavailable('TagResource');
    expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit tag color' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove tag color' })).toBeEnabled();
  });

  it('shows an UntagResource 501 and disables removal', async () => {
    vi.mocked(api.untagTopic).mockRejectedValueOnce(unavailable('UntagResource'));
    open();
    const dialog = await openRemove();
    setField(confirmationInput(dialog), 'remove');
    fireEvent.click(removalButton(dialog, 'Remove'));
    expect(await pageResults().findByText('Not implemented by the emulator')).toBeVisible();
    await expectUnavailable('UntagResource');
    expect(screen.getByRole('button', { name: 'Remove tag color' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit tag color' })).toBeEnabled();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 681, T2: the "Encryption key" setting and the tag checks.
// ---------------------------------------------------------------------------------------------------------------

const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;
const KEYS = [
  { id: 'alpha', spec: 'SYMMETRIC_DEFAULT', state: 'Enabled', aliases: ['alias/alpha', 'alias/first'] },
  { id: 'beta', spec: 'SYMMETRIC_DEFAULT', state: 'Enabled', aliases: ['alias/beta'] },
  { id: 'rsa', spec: 'RSA_2048', state: 'Enabled', aliases: ['alias/rsa'] },
  { id: 'off', spec: 'SYMMETRIC_DEFAULT', state: 'Disabled', aliases: ['alias/off'] },
];

/** The emulator's KMS behind the page's `fetch`; `gate` holds each `ListKeys` until it is opened. */
const kms: { gate: Promise<void> | undefined } = { gate: undefined };

async function answerKms(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(input, init);
  if (new URL(request.url).pathname === '/__emuforge/session') {
    return Response.json({ token: 'token-1' });
  }
  const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
  const body = JSON.parse((await request.text()) || '{}') as { KeyId?: string };
  if (operation === 'ListKeys') {
    await kms.gate;
    return Response.json({ Keys: KEYS.map(({ id }) => ({ KeyId: id, KeyArn: keyArn(id) })) });
  }
  if (operation === 'ListAliases') {
    return Response.json({
      Aliases: KEYS.flatMap(({ id, aliases }) => aliases.map((AliasName) => ({ AliasName, TargetKeyId: id }))),
    });
  }
  const key = KEYS.find(({ id }) => id === body.KeyId);
  return key === undefined
    ? Response.json({ __type: 'NotFoundException', message: 'no such key' }, { status: 400 })
    : Response.json({
        KeyMetadata: {
          KeyId: key.id,
          Arn: keyArn(key.id),
          KeyState: key.state,
          KeySpec: key.spec,
          KeyUsage: 'ENCRYPT_DECRYPT',
        },
      });
}

const keyed = (kmsKeyId: string | undefined): api.TopicRead => ({
  found: true,
  topic: {
    arn: ARN,
    displayName: 'Orders',
    policy: POLICY,
    fifo: false,
    contentBasedDeduplication: false,
    ...(kmsKeyId === undefined ? {} : { kmsKeyId }),
  },
});

const norm = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
const editKey = async () => {
  const edit = await screen.findByRole('button', { name: 'Edit encryption key' });
  await waitFor(() => {
    expect(edit).toBeEnabled();
  });
  fireEvent.click(edit);
};
/** The key choice, in the edit state ("Edit" opens it; the view shows the key as text). */
const keySelect = async () => {
  if (
    settingsContent()?.findSelect() === undefined &&
    screen.queryByRole('button', { name: 'Save changes' }) === null
  ) {
    await editKey();
  }
  return waitFor(() => {
    const select = settingsContent()?.findSelect();
    if (!select) throw new Error('Missing the Encryption key field');
    return select;
  });
};
/** After a save the editor closes and the view shows the saved key; Edit opens the choice again, started on it. */
const reopenKey = async () => {
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });
  await editKey();
};
const keyShown = async () => norm((await keySelect()).findTrigger().getElement().textContent);
const saveKey = () => screen.getByRole('button', { name: 'Save changes' });

async function chooseKey(id: string) {
  const select = await keySelect();
  select.openDropdown();
  await waitFor(() => {
    expect(select.findDropdown().findOptionByValue(keyArn(id))).not.toBeNull();
  });
  select.selectOptionByValue(keyArn(id));
}

describe('the encryption key setting (issue 681, T2)', () => {
  beforeEach(() => {
    kms.gate = undefined;
    vi.stubGlobal('fetch', answerKms);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a topic with no key → "No key" with its sentence, the field described, and save unavailable', async () => {
    open();
    expect(await keyShown()).toContain('No key');
    expect(await keyShown()).toContain("The topic's key is removed.");
    expect(
      norm(settingsContent()?.findFormField()?.getElement().textContent) !== '' &&
        settingsPanel().getByText(
          'Only enabled symmetric keys: the emulator refuses a publish under a disabled key, a key pending deletion and a key that is not symmetric.',
        ),
    ).toBeTruthy();
    expect(saveKey()).toBeDisabled();
  });

  it('view then Edit: the view shows "No key", Edit opens the choice with Save and Cancel, one "Encryption key" name', async () => {
    open();
    const edit = await screen.findByRole('button', { name: 'Edit encryption key' });
    expect(settingsPanel().getByText('No key')).toBeVisible();
    expect(settingsContent()?.findSelect()).toBeNull();
    fireEvent.click(edit);
    await keySelect();
    expect(screen.getByRole('button', { name: /^Encryption key/ })).toHaveFocus();
    expect(screen.getAllByText('Encryption key')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Encryption key/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(settingsContent()?.findSelect()).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Edit encryption key' })).toHaveFocus();
  });

  it('offers "No key" and the enabled symmetric keys only', async () => {
    open();
    const select = await keySelect();
    select.openDropdown();
    await waitFor(() => {
      expect(select.findDropdown().findOptionByValue(keyArn('beta'))).not.toBeNull();
    });
    expect(
      select
        .findDropdown()
        .findOptions()
        .map((option) => norm(option.findLabel()?.getElement().textContent)),
    ).toEqual(['No key', 'alias/alpha', 'alias/beta']);
  });

  it.each([
    ['its ARN', keyArn('alpha')],
    ['its id', 'alpha'],
    ['one of its aliases', 'alias/first'],
  ])('a topic whose key is a listed key by %s → the field shows that key, and save is unavailable', async (_, held) => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(held));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    expect(await keyShown()).not.toContain("Not in the emulator's list");
    expect(saveKey()).toBeDisabled();
  });

  it('a topic whose key matches no listed key → it stays selected with "Not in the emulator\'s list", save unavailable until another is chosen', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed('alias/gone'));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain("Not in the emulator's list");
    });
    expect(await keyShown()).toContain('alias/gone');
    expect(saveKey()).toBeDisabled();
    await chooseKey('beta');
    expect(await keyShown()).toContain('alias/beta');
    expect(saveKey()).toBeEnabled();
  });

  it('another key, save → SetTopicAttributes KmsMasterKeyId with its ARN, once; the setting shows the new key', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('alpha')));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    await chooseKey('beta');
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('beta')));
    fireEvent.click(saveKey());
    await waitFor(() => {
      expect(api.setTopicSetting).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.setTopicSetting).mock.calls[0]?.[2]).toEqual({
      name: 'KmsMasterKeyId',
      value: keyArn('beta'),
    });
    await waitFor(() => {
      expect(settingsPanel().getByText(keyArn('beta'))).toBeVisible();
    });
    await reopenKey();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/beta');
    });
    expect(saveKey()).toBeDisabled();
    expect(pageResults().getByText('Encryption key saved.')).toBeVisible();
    expect(api.setTopicSetting).toHaveBeenCalledTimes(1);
  });

  it('"No key", save → sends an empty value; "No key" there says the key is removed', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('alpha')));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    const select = await keySelect();
    select.openDropdown();
    expect(norm(select.findDropdown().findOptions()[0]?.findDescription()?.getElement().textContent)).toBe(
      "The topic's key is removed.",
    );
    select.selectOptionByValue('');
    vi.mocked(api.getTopic).mockResolvedValue(keyed(undefined));
    fireEvent.click(saveKey());
    await waitFor(() => {
      expect(api.setTopicSetting).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.setTopicSetting).mock.calls[0]?.[2]).toEqual({ name: 'KmsMasterKeyId', value: '' });
    await waitFor(() => {
      expect(settingsPanel().getByText('No key')).toBeVisible();
    });
    await reopenKey();
    expect(await keyShown()).toContain('No key');
  });

  it('(order) the topic answers after the save before the key list → the saved key is shown once both have', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('alpha')));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    await chooseKey('beta');
    let openList: () => void = () => undefined;
    kms.gate = new Promise<void>((resolve) => {
      openList = resolve;
    });
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('beta')));
    fireEvent.click(saveKey());
    await waitFor(() => {
      expect(api.setTopicSetting).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(vi.mocked(api.getTopic).mock.calls.length).toBeGreaterThan(1);
    });
    openList();
    await reopenKey();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/beta');
    });
    expect(saveKey()).toBeDisabled();
  });

  it('(order) the key list answers after the save before the topic → the saved key is shown once both have', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('alpha')));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    await chooseKey('beta');
    const read = hold<api.TopicRead>();
    vi.mocked(api.getTopic).mockReturnValue(read.promise);
    fireEvent.click(saveKey());
    await waitFor(() => {
      expect(api.setTopicSetting).toHaveBeenCalledTimes(1);
    });
    await reopenKey();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/beta');
    });
    read.resolve(keyed(keyArn('beta')));
    await waitFor(() => {
      expect(vi.mocked(api.getTopic).mock.calls.length).toBeGreaterThan(1);
    });
    expect(await keyShown()).toContain('alias/beta');
    expect(saveKey()).toBeDisabled();
  });

  it('the emulator refuses the save → the failure at the setting, the choice kept', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('alpha')));
    vi.mocked(api.setTopicSetting).mockRejectedValue(
      fail({ kind: 'other', operation: 'SetTopicAttributes', code: 'InvalidParameter', message: 'Refused key' }),
    );
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    await chooseKey('beta');
    fireEvent.click(saveKey());
    await expectSettingsAlert('Save encryption key failed', /InvalidParameter.*Refused key/);
    expect(await keyShown()).toContain('alias/beta');
    expect(saveKey()).toBeEnabled();
  });

  it('SetTopicAttributes answering 501 → the key setting cannot be saved', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(keyed(keyArn('alpha')));
    vi.mocked(api.setTopicSetting).mockRejectedValue(unavailable('SetTopicAttributes'));
    open();
    await waitFor(async () => {
      expect(await keyShown()).toContain('alias/alpha');
    });
    await chooseKey('beta');
    fireEvent.click(saveKey());
    await expectUnavailable('SetTopicAttributes');
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit encryption key' })).toBeDisabled();
  });
});

describe('checking the tag a topic saves (issue 681, T2)', () => {
  async function addTag(key: string, value = '') {
    fireEvent.click(await screen.findByRole('button', { name: 'Add tag' }));
    setField(screen.getByRole('textbox', { name: 'Key' }), key);
    if (value !== '') setField(screen.getByRole('textbox', { name: 'Value' }), value);
  }

  it.each([
    ['an aws: key', 'aws:x', '', 'A key cannot begin with “aws:”.'],
    ['a key of 129 characters', 'k'.repeat(129), '', 'A key can have up to 128 characters.'],
    ['a value of 257 characters', 'k', 'v'.repeat(257), 'A value can have up to 256 characters.'],
  ])('%s → its message at the field, and nothing is sent', async (_, key, value, message) => {
    open();
    await visibleTagCell('color');
    await addTag(key, value);
    expect(screen.getByRole('textbox', { name: value === '' ? 'Key' : 'Value' })).toHaveAccessibleDescription(
      new RegExp(message),
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('textbox', { name: 'Key' }).closest('form') as HTMLFormElement);
    expect(api.tagTopic).not.toHaveBeenCalled();
    expect(api.untagTopic).not.toHaveBeenCalled();
  });

  it('a value of 257 characters on an existing tag → its message, nothing sent', async () => {
    open();
    setField(await editTag(), 'v'.repeat(257));
    expect(screen.getByRole('textbox', { name: 'Value' })).toHaveAccessibleDescription(
      /A value can have up to 256 characters./,
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(api.tagTopic).not.toHaveBeenCalled();
  });

  it('fifty tags held → a new key is the 51st and is refused; an existing key still replaces its value', async () => {
    vi.mocked(api.listTopicTags).mockResolvedValue(
      Array.from({ length: 50 }, (_, index) => ({ key: `k${String(index)}`, value: 'v' })),
    );
    open();
    await visibleTagCell('k0');
    await addTag('extra');
    expect(screen.getByRole('textbox', { name: 'Key' })).toHaveAccessibleDescription(/A topic can have up to 50 tags./);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    setField(screen.getByRole('textbox', { name: 'Key' }), 'k7');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    expect(api.tagTopic).not.toHaveBeenCalled();
  });

  it('a 128-character key, a 256-character value and "AWS:x" are accepted → the tag is saved', async () => {
    open();
    await visibleTagCell('color');
    await addTag('AWS:x', 'v'.repeat(256));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    save();
    await waitFor(() => {
      expect(api.tagTopic).toHaveBeenCalledTimes(1);
    });
  });
});

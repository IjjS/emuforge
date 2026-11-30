import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { areaPage } from '../../area-page';
import { NoScreenPage } from '../../pages/no-screen-page';

// S3's "No screen yet" page at a path no screen of S3 has (issue 731): the same page at every such path, which says
// what is missing, and nothing is sent while it is shown. The page's own forms are the area's tests (pages/no-screen-page.test.tsx).

const STATEMENT = 'Studio has no screen for this part of Amazon Simple Storage Service yet.';
const SENTENCE = 'Opening this page changed nothing in your local emulator.';

function show(path: string) {
  const page = areaPage(path);
  if (page.kind !== 'part') {
    throw new Error(`${path} is not a part without a screen: ${page.kind}`);
  }
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      {
        path: '/aws/*',
        element: (
          <NoScreenPage
            service={page.service}
            part={{
              path,
              first: page.first === undefined ? undefined : { title: page.first.title, href: page.first.address },
            }}
          />
        ),
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

/** The path as the page's code text holds it, whatever break points it carries. */
function shownPaths(): (string | null)[] {
  return [...document.querySelectorAll('code')].map((code) => code.textContent);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("S3's \"No screen yet\" page, shown", () => {
  it.each(['/aws/s3/anything/at/all', '/aws/s3/no-such-part', '/aws/s3/bucket/b/property/tags/edit'])(
    '%s → the statement, the path as opened, the sentence that nothing changed, and "Go to S3"; no request is sent',
    (path) => {
      const fetcher = vi.fn(() => Promise.reject(new Error('no request is expected')));
      vi.stubGlobal('fetch', fetcher);

      show(path);

      expect(screen.getByRole('heading', { level: 1, name: 'No screen yet' })).toBeInTheDocument();
      expect(screen.getByText(STATEMENT)).toBeInTheDocument();
      expect(screen.getByText(SENTENCE)).toBeInTheDocument();
      expect(shownPaths()).toContain(path);
      expect(screen.getByRole('link', { name: 'Go to S3' })).toHaveAttribute('href', '/aws/s3');
      expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('the path of a bucket’s part is shown as opened, a name with an encoded slash undecoded', () => {
    show('/aws/s3/buckets/a%2Fb/metrics');

    expect(shownPaths()).toContain('/aws/s3/buckets/a%2Fb/metrics');
  });
});

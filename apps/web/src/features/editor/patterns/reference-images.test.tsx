// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReferenceImages } from './reference-images';

vi.mock('@/features/organizations/organization-provider', () => ({
  useOrganization: () => ({ active: { id: 'org' } }),
}));

afterEach(cleanup);

describe('reference images (ADR-128)', () => {
  it('opens one large and goes through the others, round the end', () => {
    render(
      <ReferenceImages
        images={[
          { assetId: 'a', label: 'Front sketch', role: 'sketch' },
          { assetId: 'b', label: null, role: 'reference' },
        ]}
      />,
    );
    const large = () => screen.getByTestId('reference-large').getAttribute('src');
    fireEvent.click(screen.getAllByTestId('reference-thumb')[0]!);
    expect(large()).toContain('/a/');
    fireEvent.click(screen.getByTestId('reference-next'));
    expect(large()).toContain('/b/');
    expect(screen.getByTestId('reference-position').textContent).toContain('2 of 2');
    fireEvent.keyDown(screen.getByTestId('reference-viewer'), { key: 'ArrowRight' });
    expect(large()).toContain('/a/');
    fireEvent.click(screen.getByTestId('reference-prev'));
    expect(large()).toContain('/b/');
  });
});

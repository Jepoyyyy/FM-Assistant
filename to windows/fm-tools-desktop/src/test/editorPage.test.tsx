import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import EditorPage from '../pages/EditorPage';
import { createTauriDesktopApi } from '../bridge/tauriDesktopApi';

const UID = 4242;

async function renderLoaded() {
  const api = createTauriDesktopApi();
  window.desktopAPI = api;
  const state = await api.getPlayerEditorState(UID);
  render(
    <MemoryRouter initialEntries={[`/editor?uid=${UID}`]}>
      <EditorPage />
    </MemoryRouter>
  );
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: state!.fullName })).toBeInTheDocument()
  );
  return state!;
}

describe('EditorPage', () => {
  beforeEach(() => {
    window.desktopAPI = createTauriDesktopApi();
  });

  it('loads state with name, CA/PA and tabs', async () => {
    const state = await renderLoaded();
    expect(screen.getByLabelText('Current Ability')).toHaveValue(state.ca);
    expect(screen.getByLabelText('Potential Ability')).toHaveValue(state.pa);
    expect(screen.getByRole('tab', { name: 'Attributes & CA/PA' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Condition & Fitness' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Nationality & Homegrown' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply Live Patch' })).toBeDisabled();
  });

  it('CA +10 with auto-sync shows delta badges and enables Apply', async () => {
    const state = await renderLoaded();
    fireEvent.change(screen.getByLabelText('Current Ability'), {
      target: { value: String(state.ca + 10) },
    });
    await waitFor(() =>
      expect(screen.getAllByTestId('attr-delta-badge').length).toBeGreaterThan(0)
    );
    expect(screen.getByRole('button', { name: 'Apply Live Patch' })).toBeEnabled();
  });

  it('editing attributes recalculates CA', async () => {
    const state = await renderLoaded();
    for (const label of ['Passing', 'Finishing', 'Tackling', 'Reflexes', 'Pace', 'Technique']) {
      const input = screen.queryByLabelText(label);
      if (input) fireEvent.change(input, { target: { value: '20' } });
    }
    const notice = await screen.findByTestId('ca-recalc-notice');
    expect(notice).toHaveTextContent(`CA recalculated: ${state.ca} ->`);
    expect(screen.getByRole('button', { name: 'Apply Live Patch' })).toBeEnabled();
  });

  it('applies Max Match Ready + second nation then undoes', async () => {
    const state = await renderLoaded();
    fireEvent.click(screen.getByRole('tab', { name: 'Condition & Fitness' }));
    fireEvent.click(screen.getByRole('button', { name: 'Max Match Ready' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Nationality & Homegrown' }));
    const select = (await screen.findByLabelText('Add second nationality')) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    const before = screen.queryAllByTestId('second-nation-chip').length;
    fireEvent.change(select, { target: { value: select.options[1].value } });
    expect(screen.getAllByTestId('second-nation-chip').length).toBe(before + 1);

    fireEvent.click(screen.getByRole('button', { name: 'Apply Live Patch' }));
    await waitFor(() =>
      expect(screen.getByTestId('editor-banner')).toHaveTextContent(/.+/)
    );
    const undo = screen.getByRole('button', { name: 'Undo Last Patch' });
    await waitFor(() => expect(undo).toBeEnabled());
    expect(screen.getAllByTestId('second-nation-chip').length).toBe(before + 1);

    fireEvent.click(undo);
    await waitFor(() => expect(undo).toBeDisabled());
    expect(screen.queryAllByTestId('second-nation-chip').length).toBe(before);
    fireEvent.click(screen.getByRole('tab', { name: 'Condition & Fitness' }));
    expect(screen.getByLabelText('Condition %')).toHaveValue(state.condition);
  });
});

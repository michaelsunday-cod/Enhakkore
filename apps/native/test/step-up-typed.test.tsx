import { fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { initI18n } from '@/core/i18n';
import { StepUpSheet } from '@/features/settings/StepUpSheet';

beforeAll(() => initI18n('en'));

it('confirming with the keyboard sends the password and code that are in the boxes', async () => {
  const onDone = jest.fn();
  await render(<StepUpSheet pending={{ needsCode: false, problem: null }} onDone={onDone} />);
  await fireEvent.changeText(screen.getByTestId('step-up-password'), 'correct ho');
  await fireEvent(screen.getByTestId('step-up-password'), 'submitEditing', { nativeEvent: { text: 'correct horse' } });
  expect(onDone).toHaveBeenCalledWith({ password: 'correct horse' });
});

// The two private-space boxes live inside larger screens: they must hand over the box's own text too.
it.each(['communities/PrivateJoinSheet', 'studyGroups/StudyGroupScreen'])('%s joins with the text in the box', (file) => {
  expect(readFileSync(`src/features/${file}.tsx`, 'utf8')).toMatch(/onSubmitEditing=\{\(e\) => .*e\.nativeEvent\.text/);
});

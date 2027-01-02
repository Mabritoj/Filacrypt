import { describe, expect, it } from 'vitest';
import { chatPage } from './chatPages';

describe('chatPage', () => {
  it.each([
    ['/inventory/spool-1', { kind: 'spool', id: 'spool-1' }],
    ['/projects/project-1', { kind: 'project', id: 'project-1' }],
    ['/inventory', undefined],
    ['/projects', undefined],
    ['/printers', undefined],
    ['/account', undefined],
  ])('knows what is open at %s', (path, viewing) => {
    expect(chatPage(path).viewing).toEqual(viewing);
  });

  it('offers questions that fit the page', () => {
    expect(chatPage('/printers').questions).toContain('What is loaded in my printers?');
    expect(chatPage('/inventory/spool-1').questions.join()).toMatch(/this spool/);
    expect(chatPage('/projects/project-1').questions.join()).toMatch(/this project/);
    expect(chatPage('/scan').questions).toEqual(chatPage('/inventory').questions);
  });
});

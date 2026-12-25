// The tabs of the window in the stand-in for VS Code. A test says which there are, and which one is seen in each group.

class TabInputWebview {
  constructor(viewType) { this.viewType = viewType; }
}

/** What `tabs` holds: the names of one group's tabs, the one in front, and whether it is the group that is worked in. */
export const group = (labels, front, isActive = true) => ({ labels, front, isActive });

/** `kinds` gives the kind of the page in a tab, by its name. Every other tab holds a file. */
export function makeTabs({ groups = [], kinds = {}, close = () => {} } = {}) {
  const listeners = [];
  let all = [];
  const arrange = (groups) => {
    all = groups.map(({ labels, front, isActive }, index) => {
      const group = { isActive, viewColumn: index + 1 };
      group.tabs = labels.map((label) => ({
        label, group, isActive: label === front, input: kinds[label] ? new TabInputWebview(kinds[label]) : { uri: label }
      }));
      return group;
    });
  };
  arrange(groups);
  const row = {
    /** The name and the column of each tab that the extension has closed, and whether the keyboard was to stay. */
    closed: [],
    /** Somebody opens, closes or chooses tabs, and VS Code tells of it. */
    arrange(...groups) {
      arrange(groups);
      for (const callback of listeners) callback({ opened: [], closed: [], changed: [] });
    }
  };
  return {
    row, TabInputWebview,
    tabGroups: {
      get all() { return all; },
      onDidChangeTabs: (callback) => { listeners.push(callback); return { dispose() {} }; },
      async close(tabs, preserveFocus) {
        close(tabs);
        for (const { label, group } of tabs) row.closed.push([label, group.viewColumn, preserveFocus]);
        for (const group of all) group.tabs = group.tabs.filter((tab) => !tabs.includes(tab));
      }
    }
  };
}

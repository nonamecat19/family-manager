export function onceSaved(save: () => Promise<unknown>, act: () => void, refuse: () => void): Promise<void> {
  return save().then(act, refuse);
}

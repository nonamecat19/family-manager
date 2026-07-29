export function onceSaved(save: () => Promise<void>, act: () => void, refuse: () => void): Promise<void> {
  return save().then(act, refuse);
}

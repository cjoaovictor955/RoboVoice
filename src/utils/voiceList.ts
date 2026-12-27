// O JSON é comum ao Estúdio e ao planejador Rust do servidor.
export function voiceList<T extends { gender: string }>(rows: T[]): Array<T & { gender: 'female' | 'male' }> {
  return rows.map(row => {
    const { gender } = row;
    if (gender !== 'female' && gender !== 'male') throw new Error('Catálogo de voz inválido.');
    return { ...row, gender };
  });
}

export const yuan = (n: number) => '¥' + (n >= 1 ? n.toFixed(2) : n.toFixed(4))

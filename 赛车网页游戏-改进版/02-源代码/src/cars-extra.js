/** 追加车辆：22 台常规超跑 + 8 台尊享赛车（五维强度高出约 20%~40%） */

export const EXTRA_CARS = [
  {
    id: 'revuelto', brand: 'Lamborghini', name: '兰博基尼 Revuelto', short: 'Revuelto',
    color: 0xb7ff2a, accent: 0x1b1e26,
    grades: { top: 'A+', accel: 'S-', steer: 'A-', drift: 'B+', stable: 'B' },
  },
  {
    id: 'valkyrie', brand: 'Aston Martin', name: '阿斯顿·马丁 Valkyrie', short: 'Valkyrie',
    color: 0x2ec4b6, accent: 0x062d2a,
    grades: { top: 'S-', accel: 'S', steer: 'A+', drift: 'B', stable: 'B-' },
  },
  {
    id: 'huayrar', brand: 'Pagani', name: '帕加尼 Huayra R', short: 'Huayra R',
    color: 0xd4af37, accent: 0x1b1e26,
    grades: { top: 'S-', accel: 'A+', steer: 'A', drift: 'A-', stable: 'B' },
  },
  {
    id: 'mclarenp1', brand: 'McLaren', name: '迈凯伦 P1', short: 'P1',
    color: 0xff7a00, accent: 0x101820,
    grades: { top: 'A', accel: 'A+', steer: 'A', drift: 'A-', stable: 'B+' },
  },
  {
    id: 'chironss', brand: 'Bugatti', name: '布加迪 Chiron Super Sport', short: 'Chiron SS',
    color: 0x1e3a8a, accent: 0xdbeafe,
    grades: { top: 'S', accel: 'A+', steer: 'B+', drift: 'B', stable: 'B' },
  },
  {
    id: 'gemera', brand: 'Koenigsegg', name: '科尼赛克 Gemera', short: 'Gemera',
    color: 0xcfd8e3, accent: 0x2b2f38,
    grades: { top: 'A-', accel: 'A+', steer: 'A-', drift: 'B', stable: 'A-' },
  },
  {
    id: 'p918', brand: 'Porsche', name: '保时捷 918 Spyder', short: '918 Spyder',
    color: 0xe8e8ea, accent: 0xc81f30,
    grades: { top: 'A-', accel: 'A+', steer: 'A-', drift: 'B+', stable: 'A-' },
  },
  {
    id: 'sf90', brand: 'Ferrari', name: '法拉利 SF90 Stradale', short: 'SF90',
    color: 0xd91f2b, accent: 0xffe066,
    grades: { top: 'A+', accel: 'S-', steer: 'A', drift: 'B+', stable: 'B' },
  },
  {
    id: 'svj', brand: 'Lamborghini', name: '兰博基尼 Aventador SVJ', short: 'SVJ',
    color: 0x9be564, accent: 0x102010,
    grades: { top: 'A', accel: 'A', steer: 'A-', drift: 'B', stable: 'A-' },
  },
  {
    id: 'vulcan', brand: 'Aston Martin', name: '阿斯顿·马丁 Vulcan', short: 'Vulcan',
    // 按车展实拍：浅薄荷绿车漆 + 黑色碳纤空力件
    color: 0xa8c3b4, accent: 0x14171d,
    grades: { top: 'A+', accel: 'A', steer: 'A+', drift: 'B-', stable: 'B' },
  },
  {
    id: 'lt765', brand: 'McLaren', name: '迈凯伦 765LT', short: '765LT',
    color: 0xff9e00, accent: 0x161616,
    grades: { top: 'A', accel: 'A+', steer: 'A', drift: 'B+', stable: 'B-' },
  },
  {
    id: 'f296', brand: 'Ferrari', name: '法拉利 296 GTB', short: '296 GTB',
    color: 0xe63946, accent: 0xfff1c1,
    grades: { top: 'A-', accel: 'A+', steer: 'A', drift: 'A-', stable: 'B+' },
  },
  {
    id: 'sto', brand: 'Lamborghini', name: '兰博基尼 Huracán STO', short: 'Huracán STO',
    color: 0x7ce0a3, accent: 0x0b2a1b,
    grades: { top: 'A-', accel: 'A', steer: 'A', drift: 'A-', stable: 'A-' },
  },
  {
    id: 'turbos', brand: 'Porsche', name: '保时捷 911 Turbo S', short: '911 Turbo S',
    color: 0xf2f4f8, accent: 0x1b1e26,
    grades: { top: 'B+', accel: 'A+', steer: 'A-', drift: 'B', stable: 'A+' },
  },
  {
    id: 'gtr', brand: 'Nissan', name: '日产 GT-R NISMO', short: 'GT-R NISMO',
    color: 0x8f9aa8, accent: 0xd62828,
    grades: { top: 'B', accel: 'A-', steer: 'A', drift: 'A-', stable: 'A' },
  },
  {
    id: 'supra', brand: 'Toyota', name: '丰田 GR Supra', short: 'GR Supra',
    color: 0xff5d5d, accent: 0x101820,
    grades: { top: 'B', accel: 'A-', steer: 'A-', drift: 'A', stable: 'B+' },
  },
  {
    id: 'm4csl', brand: 'BMW', name: '宝马 M4 CSL', short: 'M4 CSL',
    color: 0x6c7a89, accent: 0xff3b30,
    grades: { top: 'B', accel: 'A-', steer: 'A-', drift: 'B+', stable: 'B+' },
  },
  {
    id: 'gtblack', brand: 'Mercedes-AMG', name: '梅赛德斯-AMG GT Black Series', short: 'AMG GT BS',
    color: 0xffd166, accent: 0x111111,
    grades: { top: 'A-', accel: 'A', steer: 'A+', drift: 'A-', stable: 'B' },
  },
  {
    id: 'r8', brand: 'Audi', name: '奥迪 R8 V10 Performance', short: 'R8 V10',
    color: 0x4dabf7, accent: 0x0b2233,
    grades: { top: 'A-', accel: 'A', steer: 'A-', drift: 'B', stable: 'A-' },
  },
  {
    id: 'lfa', brand: 'Lexus', name: '雷克萨斯 LFA', short: 'LFA',
    color: 0xf1f1f1, accent: 0xc81f30,
    grades: { top: 'B+', accel: 'B+', steer: 'A-', drift: 'B', stable: 'A-' },
  },
  {
    id: 'mc20', brand: 'Maserati', name: '玛莎拉蒂 MC20', short: 'MC20',
    color: 0x3a86ff, accent: 0xffffff,
    grades: { top: 'A-', accel: 'A', steer: 'A-', drift: 'A-', stable: 'B' },
  },
  {
    id: 'artura', brand: 'McLaren', name: '迈凯伦 Artura', short: 'Artura',
    color: 0xffb703, accent: 0x14171d,
    grades: { top: 'B+', accel: 'A-', steer: 'A-', drift: 'B+', stable: 'A-' },
  },
];

export const PREMIUM_CARS = [
  {
    id: 'rb17', brand: 'Red Bull', name: '红牛 RB17', short: 'RB17', premium: true, price: 6000,
    color: 0x1b3a8c, accent: 0xffde59,
    grades: { top: 'S', accel: 'S-', steer: 'S', drift: 'S', stable: 'A-' },
  },
  {
    id: 'valkyrieamr', brand: 'Aston Martin', name: '阿斯顿·马丁 Valkyrie AMR Pro', short: 'Valkyrie AMR',
    premium: true, price: 5200,
    color: 0x00d1b2, accent: 0x062d2a,
    grades: { top: 'S-', accel: 'S', steer: 'S', drift: 'A+', stable: 'B+' },
  },
  {
    id: 'essenza', brand: 'Lamborghini', name: '兰博基尼 Essenza SCV12', short: 'Essenza',
    premium: true, price: 5000,
    color: 0x9ae600, accent: 0x14230a,
    grades: { top: 'A+', accel: 'S', steer: 'S', drift: 'S-', stable: 'B+' },
  },
  {
    id: 'huayrarevo', brand: 'Pagani', name: '帕加尼 Huayra R Evo', short: 'Huayra R Evo',
    premium: true, price: 4800,
    color: 0xf2c14e, accent: 0x1b1e26,
    grades: { top: 'S', accel: 'S-', steer: 'S-', drift: 'A+', stable: 'B+' },
  },
  {
    id: 'solus', brand: 'McLaren', name: '迈凯伦 Solus GT', short: 'Solus GT',
    premium: true, price: 5000,
    color: 0xff7a00, accent: 0x14171d,
    grades: { top: 'S-', accel: 'S', steer: 'A+', drift: 'S', stable: 'B+' },
  },
  {
    id: 'bolide', brand: 'Bugatti', name: '布加迪 Bolide', short: 'Bolide',
    premium: true, price: 5800,
    // 按车展实拍：亮蓝车漆 + 白色 X 形 LED 灯、黑色碳纤空力件
    color: 0x0d7fe6, accent: 0x9fb3cc,
    grades: { top: 'S', accel: 'S', steer: 'S', drift: 'S-', stable: 'B+' },
  },
  {
    id: 'jeskoabsolut', brand: 'Koenigsegg', name: '科尼赛克 Jesko Absolut', short: 'Jesko Absolut',
    premium: true, price: 5600,
    color: 0xe9eef7, accent: 0xff3b30,
    grades: { top: 'S', accel: 'S', steer: 'S-', drift: 'A+', stable: 'A' },
  },
  {
    id: 'sf90xx', brand: 'Ferrari', name: '法拉利 SF90 XX Stradale', short: 'SF90 XX',
    premium: true, price: 4600,
    // 按实拍图：银色车身 + 橙色点缀（舱盖散热口 / 尾翼端板 / 拖车钩）
    color: 0xc9ced3, accent: 0xff6a1a,
    grades: { top: 'S-', accel: 'S', steer: 'A+', drift: 'A+', stable: 'A-' },
  },
];

import kokoroReferences from '../voice-references/kokoro-references.json' with { type:'json' };

export const kokoroReferenceDigests = Object.freeze(Object.fromEntries(
  kokoroReferences.references.map(({id,sha256})=>[id,sha256])
));

// Only curated presets are shared. Device users' uploaded profiles remain private.
export const mediaVoicePresets = Object.freeze([
  {id:'jinhu-male',name:'金湖男'},
  {id:'jinhu-female',name:'金湖女'},
  {id:'dongfang-daguang',name:'巍巍东方，其道大光'},
  {id:'ecology-zhejiang',name:'生态浙江'},
  ...kokoroReferences.references.map(({id,label})=>({id,name:label,source:'kokoro'})),
].map(Object.freeze));

// Original VoxCPM2 Voice Design prompts. These do not use third-party speaker recordings.
export const mediaDesignedVoices = Object.freeze([
  {id:'corporate-female',name:'企业介绍 · 清晰女声',direction:'成年女性，中音，吐字清晰，稳重得体，普通话，企业介绍旁白'},
  {id:'documentary-male',name:'纪录片 · 沉稳男声',direction:'中年男性，沉厚低音，有呼吸感，节奏舒缓，标准普通话，纪录片旁白'},
  {id:'training-male',name:'课程讲解 · 温和男声',direction:'成年男性，温暖中音，语气耐心，停连分明，标准普通话，课程教师'},
  {id:'story-female',name:'故事旁白 · 温柔女声',direction:'成年女性，柔和中低音，温暖亲切，有叙事感，标准普通话'},
  {id:'event-female',name:'活动开场 · 明亮女声',direction:'年轻成年女性，明亮高音，语气热情，大方有力，标准普通话，活动主持'},
  {id:'announcement-male',name:'通知播报 · 醇厚男声',direction:'成年男性，饱满中低音，字正腔圆，简洁正式，标准普通话，通知播报'},
  {id:'customer-female',name:'客服引导 · 亲和女声',direction:'成年女性，轻柔中音，礼貌亲切，有微笑感，标准普通话，客服引导'},
  {id:'promo-male',name:'产品短片 · 活力男声',direction:'年轻成年男性，清亮中高音，节奏活泼，富有亲和力，标准普通话，产品短片'},
].map(Object.freeze));

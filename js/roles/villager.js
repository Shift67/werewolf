// 平民：沒有技能。人數扣掉其他角色，剩下的都是平民。

export default {
  id: 'villager',
  name: '平民',
  team: 'good',
  desc: '沒有技能，靠發言找狼人',
  detail: '沒有技能，靠聽大家發言和投票，把狼人找出來。',
  // 對話框
  art: '<path fill-rule="evenodd" d="M16 14H84Q94 14 94 24V62Q94 72 84 72H50L28 92V72H16Q6 72 6 62V24Q6 14 16 14ZM17 23Q15 23 15 25V61Q15 63 17 63H83Q85 63 85 61V25Q85 23 83 23Z"/><circle class="pop" cx="31" cy="43" r="7"/><circle class="pop" cx="50" cy="43" r="7"/><circle class="pop" cx="69" cy="43" r="7"/>',
  lines: { is: '他的身分是平民。' },
};

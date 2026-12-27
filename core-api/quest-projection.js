'use strict';

const original = require('./quest-economics.json');
const products = require('./quest-products.json');
const evidence = require('./quest-evidence.json');
const screening = require('./quest-screening.json');

// Keep the first year comparable with the 2026-12-26 scenarios. Zero churn here denotes a one-off sale.
function project(inputs, delay = 0, scale = 1) {
  const [price, startup, fixed, margin, churn, baseHours, serviceHours, firstMonth, monthly] = inputs;
  let balance = -startup, reserve = startup, units = 0, hours = 0;
  for (let month = 1; month <= 12; month++) {
    balance -= fixed;
    reserve = Math.max(reserve, -balance);
    const added = month >= firstMonth + delay ? Math.floor(monthly * scale) : 0;
    units = (churn ? units * (1 - churn / 100) : 0) + added;
    hours += baseHours + units * serviceHours;
    balance += price * units * margin / 100;
  }
  return { net: Number(balance.toFixed(2)), hours: Number(hours.toFixed(2)), reserve: Math.ceil(reserve) };
}

const economics = { ...original };
for (const [id, product] of Object.entries(products)) {
  economics[id] = {
    ...product, verdict: '待验证', ...project(product.inputs),
    low: project(product.inputs, 2, 0.5).net, high: project(product.inputs, -1, 2).net,
  };
}

for (const [id, item] of Object.entries(economics)) {
  if (evidence[id]) economics[id] = { ...item, evidence: { date: '2026-12-27', ...evidence[id] } };
}

module.exports = { project, economics, screening };

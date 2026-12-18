import React from 'react';

export function PricingSection() {
  const plans = [
    {
      name: 'Starter',
      price: '$29/mo',
      interval: 'monthly',
      features: ['Up to 5 projects', 'Email support'],
      cta: 'Start Free Trial'
    },
    {
      name: 'Pro',
      price: '$79/mo',
      interval: 'monthly',
      features: ['Unlimited projects', 'Priority support'],
      cta: 'Upgrade to Pro',
      popular: true
    }
  ];

  const faqs = [
    { question: 'Can I cancel anytime?', answer: 'Yes, subscriptions can be canceled from billing settings.' },
    { question: 'Do you offer annual billing?', answer: 'Annual plans include a 20% discount.' }
  ];

  return (
    <section>
      <h2>Simple, Transparent Pricing</h2>
      <div>
        {plans.map((plan) => (
          <div key={plan.name}>
            <h3>{plan.name}</h3>
            <p>{plan.price}</p>
          </div>
        ))}
      </div>
      <div>
        {faqs.map((faq) => (
          <details key={faq.question}>
            <summary>{faq.question}</summary>
            <p>{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

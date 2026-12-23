# Website (skylanttech.com/internship) me ambassador jodna

Ambassador link ab aisa hai: https://www.skylanttech.com/internship?ref=AB12CD&ambassador=Rahul+Sharma
Website ke internship form me ye 3 changes karo (React):

1. Form component ke andar link se values padho:

```js
const params = new URLSearchParams(window.location.search);
const ref = params.get("ref") || "";
const ambassador = params.get("ambassador") || "";
```

2. Form me ambassador dikhao:

```jsx
{ambassador && (
  <label>
    Campus Ambassador
    <input value={ambassador} readOnly />
  </label>
)}
```

3. Jahan form `POST /api/public/leads` bhejta hai, body me `ref` jodo:

```js
body: JSON.stringify({ name, phone, email, college, year, program, ref })
```

`year` ki value inme se ek honi chahiye: 1st Year, 2nd Year, 3rd Year, 4th Year, Graduate.
Agar website ka form abhi is API par data nahi bhejta, to pehle use
`https://skylant-crm-api.onrender.com/api/public/leads` par bhejna hoga.

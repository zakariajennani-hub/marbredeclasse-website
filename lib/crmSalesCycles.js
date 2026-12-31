// All commercial and commission cycles run from the 17th through the 16th, Morocco time.
const dayInMorocco=date=>new Intl.DateTimeFormat("en-CA",{
  timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"
}).format(date);
const pad=n=>String(n).padStart(2,"0");
export const moroccoBusinessDay=()=>dayInMorocco(new Date());
export const moroccoDateOf=value=>dayInMorocco(new Date(value));

export function salesCycleForDay(day){
  const [year,month,date]=String(day).slice(0,10).split("-").map(Number);
  if(!year||!month||!date)throw Error("Invalid sales cycle date");
  const start=date>=17
    ?new Date(Date.UTC(year,month-1,17))
    :new Date(Date.UTC(year,month-2,17));
  const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,16));
  return {
    start:`${start.getUTCFullYear()}-${pad(start.getUTCMonth()+1)}-17`,
    end:`${end.getUTCFullYear()}-${pad(end.getUTCMonth()+1)}-16`
  };
}

export function saleCycleStart(quote){
  if(quote.crm_sales_cycle_start)return String(quote.crm_sales_cycle_start).slice(0,10);
  if(!quote.sale_date)return null;
  return salesCycleForDay(moroccoDateOf(quote.sale_date)).start;
}
export function salesCycleForToday(){return salesCycleForDay(moroccoBusinessDay());}

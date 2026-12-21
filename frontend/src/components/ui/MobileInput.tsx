import { Smartphone } from 'lucide-react'
import { Input, type InputProps } from './Input'

/** Large numeric field for a 10-digit Indian mobile number. */
export function MobileInput(props: InputProps) {
  return (
    <Input
      inputSize="lg"
      type="tel"
      inputMode="numeric"
      autoComplete="tel-national"
      placeholder="10-digit mobile number"
      leading={<Smartphone className="size-4.5" />}
      {...props}
    />
  )
}
